/**
 * INPUT VALIDATION for the product API (zod).
 *
 * NoSQL INJECTION: MongoDB queries are JSON objects, so if we passed raw input
 * into a query, an attacker could send  ?category[$ne]=x  or  {"name":{"$gt":""}}
 * and turn a value into a query OPERATOR. Our schemas only accept plain strings
 * and numbers, so operators can never reach the database.
 */

import { z } from "zod";

/** MongoDB ObjectId: 24 hex characters. Anything else is a 404, not a crash. */
export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid product id");

export const SORT_OPTIONS = ["newest", "price_asc", "price_desc", "relevance"] as const;

/**
 * Query string for GET /products. Everything in a URL arrives as a STRING, so
 * z.coerce converts "2" -> 2. If the same param is sent twice (?page=1&page=2,
 * "HTTP parameter pollution"), Express gives an array, coercion fails -> 400.
 */
export const listQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    category: z.string().trim().toLowerCase().max(50).optional(),
    minPriceCents: z.coerce.number().int().min(0).optional(),
    maxPriceCents: z.coerce.number().int().min(0).optional(),
    sort: z.enum(SORT_OPTIONS).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    // Cap the page size: otherwise ?limit=1000000 could dump the whole catalog.
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .refine(
    (query) =>
      query.minPriceCents === undefined ||
      query.maxPriceCents === undefined ||
      query.minPriceCents <= query.maxPriceCents,
    { message: "minPriceCents must be <= maxPriceCents", path: ["minPriceCents"] },
  );

export type ListQuery = z.infer<typeof listQuerySchema>;

const productFields = {
  name: z.string().trim().min(1, "Name is required").max(120),
  description: z.string().trim().max(2000),
  // Integer cents, max 1 crore rupees - stops absurd or negative prices.
  priceCents: z.number().int("Price must be in whole cents").min(0).max(1_000_000_000),
  category: z.string().trim().toLowerCase().min(1, "Category is required").max(50),
  // Only http(s) URLs: blocks "javascript:alert(1)" which would become stored XSS
  // the moment the frontend renders it inside <img src> or <a href>.
  imageUrl: z.union([z.url({ protocol: /^https?$/ }), z.literal("")]),
  stock: z.number().int().min(0).max(1_000_000),
};

export const createProductSchema = z
  .object({
    ...productFields,
    description: productFields.description.default(""),
    imageUrl: productFields.imageUrl.default(""),
    stock: productFields.stock.default(0),
  })
  .strict();

/** PATCH: every field optional, but at least one must be present. */
export const updateProductSchema = z
  .object({
    name: productFields.name.optional(),
    description: productFields.description.optional(),
    priceCents: productFields.priceCents.optional(),
    category: productFields.category.optional(),
    imageUrl: productFields.imageUrl.optional(),
    stock: productFields.stock.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: "Provide at least one field" });

/** Body of the internal reserve/release endpoints. */
export const stockItemsSchema = z
  .object({
    items: z
      .array(
        z.object({
          productId: objectIdSchema,
          quantity: z.number().int().min(1).max(99),
        }),
      )
      .min(1)
      .max(50),
  })
  .strict();

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
