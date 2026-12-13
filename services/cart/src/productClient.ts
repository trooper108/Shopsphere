/**
 * Talks to the product service to get CURRENT product details (name, price, stock).
 * The cart service never stores those itself - the product service owns that data.
 */

import { callService, forwardIdentity, type Logger } from "@shopsphere/shared";
import type { Request } from "express";
import { config } from "./config";

export interface ProductInfo {
  id: string;
  name: string;
  priceCents: number;
  imageUrl: string;
  stock: number;
}

/** Returns the product, or null if it doesn't exist / is no longer for sale. */
export async function fetchProduct(
  req: Request,
  productId: string,
  logger: Logger,
): Promise<ProductInfo | null> {
  const { status, data } = await callService<ProductInfo>({
    service: "product",
    baseUrl: config.productServiceUrl,
    path: `/${encodeURIComponent(productId)}`, // encode: never trust ids in URLs
    headers: forwardIdentity(req),
  });
  if (status === 404) return null;
  if (status !== 200) {
    logger.error({ status, productId }, "unexpected product service response");
    throw new Error(`product service returned ${status}`);
  }
  return data;
}
