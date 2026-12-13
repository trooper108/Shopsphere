/**
 * CALLS TO OTHER SERVICES made by the order service.
 *   cart service    - read the user's cart, clear it after checkout
 *   product service - reserve stock (and get authoritative prices), release stock
 */

import type { Request } from "express";
import {
  AppError,
  ConflictError,
  INTERNAL_TOKEN_HEADER,
  ServiceUnavailableError,
  callService,
  forwardIdentity,
} from "@shopsphere/shared";
import { config } from "./config";

interface CartResponse {
  items: { productId: string; quantity: number; inStock: boolean; name: string }[];
}

export interface ReservedItem {
  productId: string;
  quantity: number;
  name: string;
  priceCents: number;
}

const internalHeaders = { [INTERNAL_TOKEN_HEADER]: config.internalToken };

export async function getCart(req: Request): Promise<CartResponse> {
  const { status, data } = await callService<CartResponse>({
    service: "cart",
    baseUrl: config.cartServiceUrl,
    path: "/",
    headers: forwardIdentity(req),
  });
  if (status !== 200) throw new ServiceUnavailableError("cart");
  return data;
}

export async function clearCart(req: Request): Promise<void> {
  const { status } = await callService({
    service: "cart",
    baseUrl: config.cartServiceUrl,
    path: "/",
    method: "DELETE",
    headers: forwardIdentity(req),
  });
  if (status !== 204) throw new ServiceUnavailableError("cart");
}

/**
 * Reserves stock for every item. Returns the product names and prices FROM THE
 * PRODUCT SERVICE - the order total is computed from these, never from anything
 * the client sent. (Client-supplied prices = "price tampering" vulnerability.)
 */
export async function reserveStock(
  items: { productId: string; quantity: number }[],
  requestId?: string,
): Promise<ReservedItem[]> {
  const { status, data } = await callService<{
    items: ReservedItem[];
    error?: { message: string };
  }>({
    service: "product",
    baseUrl: config.productServiceUrl,
    path: "/internal/stock/reserve",
    method: "POST",
    body: { items },
    headers: { ...internalHeaders, ...(requestId && { "x-request-id": requestId }) },
  });

  if (status === 200) return data.items;
  if (status === 409)
    throw new ConflictError(data.error?.message ?? "Out of stock", "OUT_OF_STOCK");
  if (status === 404) {
    throw new AppError(
      409,
      "PRODUCT_UNAVAILABLE",
      data.error?.message ?? "A product is unavailable",
    );
  }
  throw new ServiceUnavailableError("product");
}

export async function releaseStock(
  items: { productId: string; quantity: number }[],
): Promise<void> {
  const { status } = await callService({
    service: "product",
    baseUrl: config.productServiceUrl,
    path: "/internal/stock/release",
    method: "POST",
    body: { items },
    headers: internalHeaders,
  });
  if (status !== 204) throw new ServiceUnavailableError("product");
}
