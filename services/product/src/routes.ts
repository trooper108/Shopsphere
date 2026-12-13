/**
 * PRODUCT ROUTES (public URL = /api/products + path; the gateway strips the prefix)
 *
 *   GET    /              list/search  ?q=&category=&minPriceCents=&maxPriceCents=&sort=&page=&limit=
 *   GET    /categories    distinct categories
 *   GET    /:id           one product
 *   POST   /              create      (admin)
 *   PATCH  /:id           update      (admin)
 *   DELETE /:id           soft delete (admin)
 *
 * The X-Cache response header shows HIT or MISS, handy for demos and debugging.
 */

import { Router, type Response } from "express";
import { NotFoundError, parseOrThrow, requireAdmin } from "@shopsphere/shared";
import type { CacheStatus } from "./cache";
import {
  createProductSchema,
  listQuerySchema,
  objectIdSchema,
  updateProductSchema,
} from "./schemas";
import * as productService from "./services/productService";

export const productRouter = Router();

function sendCached(res: Response, result: { value: unknown; cache: CacheStatus }): void {
  res.setHeader("X-Cache", result.cache);
  res.json(result.value);
}

/** Invalid ObjectId -> 404 (to the client it simply doesn't exist). */
function parseId(raw: unknown): string {
  const result = objectIdSchema.safeParse(raw);
  if (!result.success) throw new NotFoundError("Product not found");
  return result.data;
}

productRouter.get("/", async (req, res) => {
  const query = parseOrThrow(listQuerySchema, req.query);
  sendCached(res, await productService.listProducts(query));
});

// Must be registered BEFORE "/:id", otherwise "categories" would be treated as an id.
productRouter.get("/categories", async (_req, res) => {
  sendCached(res, await productService.listCategories());
});

productRouter.get("/:id", async (req, res) => {
  sendCached(res, await productService.getProduct(parseId(req.params.id)));
});

productRouter.post("/", async (req, res) => {
  const admin = requireAdmin(req);
  const input = parseOrThrow(createProductSchema, req.body);
  res.status(201).json(await productService.createProduct(input, admin.id));
});

productRouter.patch("/:id", async (req, res) => {
  const admin = requireAdmin(req);
  const id = parseId(req.params.id);
  const input = parseOrThrow(updateProductSchema, req.body);
  res.json(await productService.updateProduct(id, input, admin.id));
});

productRouter.delete("/:id", async (req, res) => {
  const admin = requireAdmin(req);
  await productService.deleteProduct(parseId(req.params.id), admin.id);
  res.status(204).end();
});
