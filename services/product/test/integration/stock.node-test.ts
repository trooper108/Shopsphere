/**
 * INTEGRATION TEST: stock reservation against a REAL MongoDB.
 *
 * WHY NODE'S BUILT-IN TEST RUNNER (node:test) AND NOT JEST HERE?
 * Jest runs each test file inside a VM sandbox. With MongoDB driver 7.x the
 * connection handshake fails inside that sandbox ("Missing required sub-document
 * 'driver'"), while the very same code works in plain Node. node:test runs in a
 * normal Node process, so the driver behaves exactly as in production.
 * Run it with:  npm run test:mongo
 *
 * The anti-overselling guarantee comes from MongoDB's ATOMIC conditional update,
 * so we hammer it with concurrent requests and check the invariants:
 *   - never more units sold than in stock, stock never negative
 *   - compensation restores stock when a multi-item reservation fails
 *   - a re-delivered cancellation event returns stock only ONCE
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";
import { createEvent, waitForRedis } from "@shopsphere/shared";
import { redis } from "../../src/cache";
import { connectMongo } from "../../src/db/mongo";
import { ProcessedEvent, handleOrderStatusChanged } from "../../src/events";
import { Product } from "../../src/models/Product";
import { releaseStock, reserveStock } from "../../src/services/stockService";

const TEST_CATEGORY = "it-test";
const createdEventIds: string[] = [];

async function newProduct(stock: number): Promise<string> {
  const product = await Product.create({
    name: `IT product ${Math.random().toString(36).slice(2, 8)}`,
    priceCents: 1000,
    category: TEST_CATEGORY,
    stock,
  });
  return product._id.toString();
}
const stockOf = async (id: string) => (await Product.findById(id).lean())!.stock;
const statusOf = (err: unknown) => (err as { statusCode?: number }).statusCode;

before(async () => {
  await waitForRedis(redis); // stock changes invalidate the product cache
  await connectMongo();
  await ProcessedEvent.createIndexes();
});

after(async () => {
  await Product.deleteMany({ category: TEST_CATEGORY });
  await ProcessedEvent.deleteMany({
    _id: { $in: createdEventIds.map((id) => `product.release-stock:${id}`) },
  });
  await mongoose.disconnect();
  await redis.quit();
});

describe("reserveStock", () => {
  it("20 shoppers race for 5 units: exactly 5 succeed, stock ends at 0", async () => {
    const id = await newProduct(5);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => reserveStock([{ productId: id, quantity: 1 }])),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    const outOfStock = results.filter(
      (r) => r.status === "rejected" && (r.reason as { code?: string }).code === "OUT_OF_STOCK",
    ).length;

    assert.equal(succeeded, 5);
    assert.equal(outOfStock, 15);
    assert.equal(await stockOf(id), 0); // never negative
  });

  it("returns authoritative name and price from the database", async () => {
    const id = await newProduct(3);
    const [item] = await reserveStock([{ productId: id, quantity: 2 }]);
    assert.equal(item?.priceCents, 1000);
    assert.equal(item?.quantity, 2);
    assert.equal(await stockOf(id), 1);
  });

  it("COMPENSATES: if the 2nd item fails, the 1st item's stock is given back", async () => {
    const plenty = await newProduct(10);
    const soldOut = await newProduct(0);
    await assert.rejects(
      reserveStock([
        { productId: plenty, quantity: 3 },
        { productId: soldOut, quantity: 1 },
      ]),
      (err) => statusOf(err) === 409,
    );
    assert.equal(await stockOf(plenty), 10);
  });

  it("does not sell an inactive product", async () => {
    const id = await newProduct(5);
    await Product.updateOne({ _id: id }, { isActive: false });
    await assert.rejects(
      reserveStock([{ productId: id, quantity: 1 }]),
      (err) => statusOf(err) === 404,
    );
  });

  it("releaseStock gives units back", async () => {
    const id = await newProduct(2);
    await releaseStock([{ productId: id, quantity: 3 }]);
    assert.equal(await stockOf(id), 5);
  });
});

describe("cancellation event handler", () => {
  const cancelEvent = (productId: string, to = "cancelled") => {
    const event = createEvent("order.status_changed", "order", {
      orderId: "00000000-0000-4000-8000-000000000000",
      userId: "it-user",
      from: "pending",
      to,
      items: [{ productId, quantity: 2 }],
    } as never);
    createdEventIds.push(event.id);
    return event;
  };

  it("returns stock ONCE even if the same event is delivered twice", async () => {
    const id = await newProduct(5);
    const event = cancelEvent(id);
    await handleOrderStatusChanged(event);
    await handleOrderStatusChanged(event); // duplicate delivery
    assert.equal(await stockOf(id), 7);
  });

  it("ignores status changes other than cancellation", async () => {
    const id = await newProduct(5);
    await handleOrderStatusChanged(cancelEvent(id, "shipped"));
    assert.equal(await stockOf(id), 5);
  });
});
