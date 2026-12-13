/**
 * CART ROUTES (public URL = /api/cart + path). The gateway only lets logged-in
 * users through; each user can only ever see/change THEIR OWN cart, because the
 * user id comes from the verified token - never from the URL or body.
 *
 *   GET    /                    -> the cart with live prices
 *   POST   /items               { productId, quantity }  add (increments)
 *   PUT    /items/:productId    { quantity }             set exact quantity (0 = remove)
 *   DELETE /items/:productId                             remove one product
 *   DELETE /                                             empty the cart
 */

import { Router } from "express";
import { z } from "zod";
import { NotFoundError, parseOrThrow, requireUser } from "@shopsphere/shared";
import * as cartService from "./cartService";

const productIdSchema = z.string().regex(/^[a-f0-9]{24}$/i);
const addSchema = z
  .object({ productId: productIdSchema, quantity: z.number().int().min(1).max(99).default(1) })
  .strict();
const setSchema = z.object({ quantity: z.number().int().min(0).max(99) }).strict();

function parseProductId(raw: unknown): string {
  const result = productIdSchema.safeParse(raw);
  if (!result.success) throw new NotFoundError("Product not found");
  return result.data;
}

export const cartRouter = Router();

cartRouter.get("/", async (req, res) => {
  const user = requireUser(req);
  res.json(await cartService.getCart(req, user.id));
});

cartRouter.post("/items", async (req, res) => {
  const user = requireUser(req);
  const { productId, quantity } = parseOrThrow(addSchema, req.body);
  await cartService.addItem(req, user.id, productId, quantity);
  res.status(201).json(await cartService.getCart(req, user.id));
});

cartRouter.put("/items/:productId", async (req, res) => {
  const user = requireUser(req);
  const productId = parseProductId(req.params.productId);
  const { quantity } = parseOrThrow(setSchema, req.body);
  await cartService.setItemQuantity(req, user.id, productId, quantity);
  res.json(await cartService.getCart(req, user.id));
});

cartRouter.delete("/items/:productId", async (req, res) => {
  const user = requireUser(req);
  await cartService.removeItem(user.id, parseProductId(req.params.productId));
  res.json(await cartService.getCart(req, user.id));
});

cartRouter.delete("/", async (req, res) => {
  const user = requireUser(req);
  await cartService.clearCart(user.id);
  res.status(204).end();
});
