/**
 * CART BUSINESS LOGIC
 */

import type { Request } from "express";
import { ConflictError, NotFoundError, ValidationError } from "@shopsphere/shared";
import { cartStore } from "./cartStore";
import { config } from "./config";
import { logger } from "./logger";
import { fetchProduct } from "./productClient";

export interface CartItem {
  productId: string;
  name: string;
  imageUrl: string;
  priceCents: number;
  quantity: number;
  lineTotalCents: number;
  /** false if the product now has less stock than the cart quantity. */
  inStock: boolean;
}

export interface Cart {
  items: CartItem[];
  itemCount: number; // total units
  totalCents: number;
}

/**
 * Builds the cart with live product data. Products are fetched IN PARALLEL
 * (Promise.all) - the product service has them cached in Redis, so this is fast.
 *
 * Note: one HTTP call per item is the "N+1 requests" pattern. Fine for carts
 * (max 50 items, cached), but a batch endpoint (GET /products?ids=a,b,c) would
 * be the next optimisation for bigger lists.
 */
export async function getCart(req: Request, userId: string): Promise<Cart> {
  const entries = Object.entries(await cartStore.getAll(userId));

  const results = await Promise.all(
    entries.map(async ([productId, quantity]) => ({
      productId,
      quantity,
      product: await fetchProduct(req, productId, logger),
    })),
  );

  const items: CartItem[] = [];
  for (const { productId, quantity, product } of results) {
    if (!product) {
      // Product was deleted since it was added: drop it from the cart silently.
      await cartStore.removeItem(userId, productId);
      continue;
    }
    items.push({
      productId,
      name: product.name,
      imageUrl: product.imageUrl,
      priceCents: product.priceCents,
      quantity,
      lineTotalCents: product.priceCents * quantity, // integers: exact math
      inStock: product.stock >= quantity,
    });
  }

  return {
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    totalCents: items.reduce((sum, item) => sum + item.lineTotalCents, 0),
  };
}

/** Sets an absolute quantity (0 = remove). Validates against live stock. */
export async function setItemQuantity(
  req: Request,
  userId: string,
  productId: string,
  quantity: number,
): Promise<void> {
  if (quantity === 0) {
    await cartStore.removeItem(userId, productId);
    return;
  }

  const product = await fetchProduct(req, productId, logger);
  if (!product) throw new NotFoundError("Product not found");

  const current = await cartStore.getQuantity(userId, productId);
  if (current === 0 && (await cartStore.countItems(userId)) >= config.maxDistinctItems) {
    throw new ValidationError([], `A cart can hold at most ${config.maxDistinctItems} products`);
  }
  if (quantity > product.stock) {
    throw new ConflictError(`Only ${product.stock} left in stock`, "OUT_OF_STOCK");
  }

  await cartStore.setQuantity(userId, productId, quantity);
}

/** "Add to cart" = increase the existing quantity. */
export async function addItem(
  req: Request,
  userId: string,
  productId: string,
  quantity: number,
): Promise<void> {
  const current = await cartStore.getQuantity(userId, productId);
  const next = current + quantity;
  if (next > config.maxQuantityPerItem) {
    throw new ValidationError([], `At most ${config.maxQuantityPerItem} of one product per cart`);
  }
  await setItemQuantity(req, userId, productId, next);
}

export function removeItem(userId: string, productId: string): Promise<void> {
  return cartStore.removeItem(userId, productId);
}

export function clearCart(userId: string): Promise<void> {
  return cartStore.clear(userId);
}
