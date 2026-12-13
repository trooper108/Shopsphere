/**
 * ORDER ROUTES (public URL = /api/orders + path; the gateway requires login)
 *
 *   POST  /               checkout: turn the cart into an order    -> 201
 *   GET   /               my orders  ?page=&limit=&status=&scope=all (admin: everyone's)
 *   GET   /:id            one order with items + status history
 *   POST  /:id/cancel     { reason? }          user: own pending order; admin: any allowed
 *   PATCH /:id/status     { status, reason? }  admin only
 */

import { Router } from "express";
import { z } from "zod";
import {
  NotFoundError,
  parseOrThrow,
  requireAdmin,
  requireInternalCaller,
  requireUser,
} from "@shopsphere/shared";
import { config } from "./config";
import { ORDER_STATUSES } from "./orderStatus";
import * as orderService from "./orderService";

const uuidSchema = z.uuid();
const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  status: z.enum(ORDER_STATUSES).optional(),
  scope: z.enum(["mine", "all"]).default("mine"),
});
const cancelSchema = z.object({ reason: z.string().trim().max(500).optional() }).strict();
const statusSchema = z
  .object({ status: z.enum(ORDER_STATUSES), reason: z.string().trim().max(500).optional() })
  .strict();

function parseId(raw: unknown): string {
  const result = uuidSchema.safeParse(raw);
  if (!result.success) throw new NotFoundError("Order not found");
  return result.data;
}

export const orderRouter = Router();

// INTERNAL: the payment service reads an order's amount, owner and status here.
// Shared-secret protected, and the gateway blocks every /internal path.
orderRouter.get("/internal/orders/:id", async (req, res) => {
  requireInternalCaller(req, config.internalToken);
  res.json(await orderService.getOrderInternal(parseId(req.params.id)));
});

orderRouter.post("/", async (req, res) => {
  const user = requireUser(req);
  res.status(201).json(await orderService.checkout(req, user));
});

orderRouter.get("/", async (req, res) => {
  const user = requireUser(req);
  res.json(await orderService.listOrders(user, parseOrThrow(listSchema, req.query)));
});

orderRouter.get("/:id", async (req, res) => {
  const user = requireUser(req);
  res.json(await orderService.getOrder(parseId(req.params.id), user));
});

orderRouter.post("/:id/cancel", async (req, res) => {
  const user = requireUser(req);
  const { reason } = parseOrThrow(cancelSchema, req.body ?? {});
  res.json(await orderService.changeStatus(parseId(req.params.id), "cancelled", user, reason));
});

orderRouter.patch("/:id/status", async (req, res) => {
  const admin = requireAdmin(req);
  const { status, reason } = parseOrThrow(statusSchema, req.body);
  res.json(await orderService.changeStatus(parseId(req.params.id), status, admin, reason));
});
