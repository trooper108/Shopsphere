/**
 * PRODUCT SERVICE - business logic for the catalog (no HTTP code here).
 */

import type { QueryFilter, SortOrder } from "mongoose";
import { NotFoundError } from "@shopsphere/shared";
import { productCache, type CacheStatus } from "../cache";
import { logger } from "../logger";
import { Product, type ProductDoc } from "../models/Product";
import type { CreateProductInput, ListQuery, UpdateProductInput } from "../schemas";

/** What clients receive: `id` instead of Mongo's `_id`, no internal `__v` field. */
export interface ProductDto {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  category: string;
  imageUrl: string;
  stock: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

type LeanProduct = ProductDoc & { _id: unknown; createdAt: Date; updatedAt: Date };

function toDto(doc: LeanProduct): ProductDto {
  return {
    id: String(doc._id),
    name: doc.name,
    description: doc.description,
    priceCents: doc.priceCents,
    category: doc.category,
    imageUrl: doc.imageUrl,
    stock: doc.stock,
    isActive: doc.isActive,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

/**
 * LIST + SEARCH + FILTER + SORT + PAGINATE.
 *
 * PAGINATION here is "offset-based": skip (page-1)*limit documents, take `limit`.
 * Simple, and lets the UI jump to page 7. Downside: MongoDB still walks past all
 * skipped documents, so page 10,000 is slow. Big sites use "cursor-based"
 * pagination ("give me 12 items after id X") - a good interview talking point.
 */
export async function listProducts(
  query: ListQuery,
): Promise<{ value: Page<ProductDto>; cache: CacheStatus }> {
  return productCache.list(query, async () => {
    // Build the filter from VALIDATED values only (see schemas.ts on NoSQL injection).
    const filter: QueryFilter<ProductDoc> = { isActive: true };
    if (query.category) filter.category = query.category;
    if (query.minPriceCents !== undefined || query.maxPriceCents !== undefined) {
      filter.priceCents = {
        ...(query.minPriceCents !== undefined && { $gte: query.minPriceCents }),
        ...(query.maxPriceCents !== undefined && { $lte: query.maxPriceCents }),
      };
    }
    if (query.q) filter.$text = { $search: query.q };

    // Default sort: by relevance when searching, otherwise newest first.
    const sortKey = query.sort ?? (query.q ? "relevance" : "newest");
    // _id is a tie-breaker: without a UNIQUE last sort key, items with the same
    // price could appear on two pages or on none as you paginate.
    const sorts: Record<string, Record<string, SortOrder | { $meta: "textScore" }>> = {
      newest: { createdAt: -1, _id: -1 },
      price_asc: { priceCents: 1, _id: 1 },
      price_desc: { priceCents: -1, _id: -1 },
      relevance: query.q ? { score: { $meta: "textScore" }, _id: -1 } : { createdAt: -1, _id: -1 },
    };

    // Run the page query and the total count IN PARALLEL - two round trips at once.
    const [docs, total] = await Promise.all([
      Product.find(filter, query.q ? { score: { $meta: "textScore" } } : {})
        .sort(sorts[sortKey])
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        // .lean() returns plain JS objects instead of full Mongoose documents:
        // much faster and lighter when we only READ.
        .lean<LeanProduct[]>(),
      Product.countDocuments(filter),
    ]);

    return {
      items: docs.map(toDto),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    };
  });
}

export async function getProduct(id: string): Promise<{ value: ProductDto; cache: CacheStatus }> {
  const result = await productCache.item(id, async () => {
    const doc = await Product.findOne({ _id: id, isActive: true }).lean<LeanProduct>();
    return doc ? toDto(doc) : null;
  });
  if (!result.value) throw new NotFoundError("Product not found");
  return { value: result.value, cache: result.cache };
}

export async function listCategories(): Promise<{ value: string[]; cache: CacheStatus }> {
  return productCache.list({ type: "categories" }, async () => {
    const categories = await Product.distinct("category", { isActive: true });
    return categories.sort();
  });
}

export async function createProduct(
  input: CreateProductInput,
  adminId: string,
): Promise<ProductDto> {
  const doc = await Product.create(input);
  await productCache.invalidate();
  logger.info({ productId: doc.id, adminId }, "product created");
  return toDto(doc.toObject() as LeanProduct);
}

export async function updateProduct(
  id: string,
  input: UpdateProductInput,
  adminId: string,
): Promise<ProductDto> {
  const doc = await Product.findByIdAndUpdate(id, input, {
    returnDocument: "after", // return the UPDATED document, not the old one
    runValidators: true, // apply schema validation on updates too (off by default!)
  }).lean<LeanProduct>();
  if (!doc) throw new NotFoundError("Product not found");

  await productCache.invalidate(id);
  logger.info({ productId: id, adminId, fields: Object.keys(input) }, "product updated");
  return toDto(doc);
}

/** SOFT delete: hide from the shop, keep the document for order history. */
export async function deleteProduct(id: string, adminId: string): Promise<void> {
  const doc = await Product.findOneAndUpdate(
    { _id: id, isActive: true },
    { isActive: false },
  ).lean();
  if (!doc) throw new NotFoundError("Product not found");

  await productCache.invalidate(id);
  logger.info({ productId: id, adminId }, "product deleted (soft)");
}
