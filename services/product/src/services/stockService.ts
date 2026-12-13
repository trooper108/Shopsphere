/**
 * STOCK RESERVATION - called by the order service at checkout.
 *
 * THE PROBLEM: 2 shoppers buy the last laptop at the same moment. A naive
 *     1. read stock (1)  2. check >= 1  3. write stock - 1
 * lets BOTH pass step 2 before either writes: stock becomes -1 ("overselling").
 * This is a RACE CONDITION, specifically a "check-then-act" bug.
 *
 * THE FIX: do the check and the write in ONE ATOMIC database operation:
 *     updateOne({ _id, stock: { $gte: 1 } }, { $inc: { stock: -1 } })
 * MongoDB applies it to the document atomically: the second shopper's update
 * finds stock 0, the condition fails, nothing changes. No locks needed.
 *
 * MULTIPLE ITEMS: our local MongoDB is a single server (no replica set), so we
 * can't use a multi-document transaction. Instead, if item 3 of 4 fails, we
 * COMPENSATE: give back the stock already taken for items 1 and 2. "Undo by doing
 * the opposite" is the core idea of the SAGA pattern (more in the order service).
 */

import { ConflictError, NotFoundError } from "@shopsphere/shared";
import { productCache } from "../cache";
import { logger } from "../logger";
import { Product } from "../models/Product";

export interface StockItem {
  productId: string;
  quantity: number;
}

/** What the order service receives: authoritative name + price at this moment. */
export interface ReservedItem extends StockItem {
  name: string;
  priceCents: number;
}

export async function reserveStock(items: StockItem[]): Promise<ReservedItem[]> {
  const reserved: ReservedItem[] = [];

  for (const item of items) {
    // Atomic "decrement only if enough stock and still for sale".
    const doc = await Product.findOneAndUpdate(
      { _id: item.productId, isActive: true, stock: { $gte: item.quantity } },
      { $inc: { stock: -item.quantity } },
      { returnDocument: "after", projection: { name: 1, priceCents: 1 } },
    ).lean<{ name: string; priceCents: number }>();

    if (!doc) {
      // Undo what we already reserved for earlier items, then report the problem.
      await releaseStock(reserved);
      const exists = await Product.exists({ _id: item.productId, isActive: true });
      if (!exists) throw new NotFoundError(`Product ${item.productId} is no longer available`);
      throw new ConflictError(`Not enough stock for product ${item.productId}`, "OUT_OF_STOCK");
    }

    reserved.push({ ...item, name: doc.name, priceCents: doc.priceCents });
  }

  // Stock numbers are part of cached product data - drop those cache entries.
  await Promise.all(items.map((item) => productCache.invalidate(item.productId)));
  logger.info({ items: items.length }, "stock reserved");
  return reserved;
}

/** Gives stock back (order cancelled, or a later checkout step failed). */
export async function releaseStock(items: StockItem[]): Promise<void> {
  if (items.length === 0) return;
  // bulkWrite: all increments in one round trip. No isActive condition: stock
  // returns even if the product was deactivated in the meantime.
  await Product.bulkWrite(
    items.map((item) => ({
      updateOne: { filter: { _id: item.productId }, update: { $inc: { stock: item.quantity } } },
    })),
  );
  await Promise.all(items.map((item) => productCache.invalidate(item.productId)));
  logger.info({ items: items.length }, "stock released");
}
