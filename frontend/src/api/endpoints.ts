/**
 * One small, typed function per backend endpoint. Components call these
 * instead of building URLs themselves.
 */

import { api } from "./client";
import type {
  AppNotification,
  AuthResult,
  Cart,
  Order,
  OrderStatus,
  Page,
  Payment,
  PaymentMethod,
  Product,
  User,
} from "./types";

export interface ProductQuery {
  q?: string;
  category?: string;
  sort?: string;
  page?: number;
  limit?: number;
}

/** Builds "?a=1&b=2", skipping empty values. */
function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const authApi = {
  login: (email: string, password: string) =>
    api<AuthResult>("/auth/login", { method: "POST", body: { email, password }, auth: false }),
  register: (name: string, email: string, password: string) =>
    api<AuthResult>("/auth/register", {
      method: "POST",
      body: { name, email, password },
      auth: false,
    }),
  logout: (refreshToken: string) =>
    api<void>("/auth/logout", { method: "POST", body: { refreshToken }, auth: false }),
  me: () => api<{ user: User }>("/auth/me"),
};

export const productApi = {
  list: (params: ProductQuery) =>
    api<Page<Product>>(`/products${query({ ...params })}`, { auth: false }),
  categories: () => api<string[]>("/products/categories", { auth: false }),
  get: (id: string) => api<Product>(`/products/${encodeURIComponent(id)}`, { auth: false }),
  create: (input: {
    name: string;
    description: string;
    priceCents: number;
    category: string;
    imageUrl: string;
    stock: number;
  }) => api<Product>("/products", { method: "POST", body: input }),
};

export const cartApi = {
  get: () => api<Cart>("/cart"),
  add: (productId: string, quantity = 1) =>
    api<Cart>("/cart/items", { method: "POST", body: { productId, quantity } }),
  setQuantity: (productId: string, quantity: number) =>
    api<Cart>(`/cart/items/${encodeURIComponent(productId)}`, {
      method: "PUT",
      body: { quantity },
    }),
  remove: (productId: string) =>
    api<Cart>(`/cart/items/${encodeURIComponent(productId)}`, { method: "DELETE" }),
};

export const orderApi = {
  checkout: () => api<Order>("/orders", { method: "POST" }),
  list: (params: { page?: number; status?: OrderStatus; scope?: "mine" | "all" } = {}) =>
    api<Page<Order>>(`/orders${query({ ...params })}`),
  get: (id: string) => api<Order>(`/orders/${encodeURIComponent(id)}`),
  cancel: (id: string, reason?: string) =>
    api<Order>(`/orders/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: reason ? { reason } : {},
    }),
  setStatus: (id: string, status: OrderStatus) =>
    api<Order>(`/orders/${encodeURIComponent(id)}/status`, { method: "PATCH", body: { status } }),
};

export const paymentApi = {
  /**
   * The caller creates the Idempotency-Key ONCE per payment attempt and reuses it
   * for retries of that attempt, so a double click or network retry can never
   * charge twice.
   */
  pay: (orderId: string, method: PaymentMethod, idempotencyKey: string) =>
    api<Payment>("/payments", {
      method: "POST",
      body: { orderId, method },
      headers: { "Idempotency-Key": idempotencyKey },
    }),
  list: (orderId?: string) => api<{ items: Payment[] }>(`/payments${query({ orderId })}`),
};

export const notificationApi = {
  list: () => api<{ items: AppNotification[] }>("/notifications"),
};
