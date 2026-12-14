/**
 * API TYPES - the shapes our backend returns (see /docs on the gateway).
 * Writing them once gives autocomplete and type checks in every component.
 */

export type Role = "user" | "admin";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthResult extends Tokens {
  user: User;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  category: string;
  imageUrl: string;
  stock: number;
  isActive: boolean;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface CartItem {
  productId: string;
  name: string;
  imageUrl: string;
  priceCents: number;
  quantity: number;
  lineTotalCents: number;
  inStock: boolean;
}

export interface Cart {
  items: CartItem[];
  itemCount: number;
  totalCents: number;
}

export type OrderStatus = "pending" | "paid" | "shipped" | "delivered" | "cancelled";

export interface OrderItem {
  productId: string;
  name: string;
  /** Price at the moment of checkout (later price changes don't affect the order). */
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface StatusChange {
  from: OrderStatus | null;
  to: OrderStatus;
  /** A user id, or "system" when an event caused the change. */
  changedBy: string;
  reason: string | null;
  at: string;
}

export interface Order {
  id: string;
  userId: string;
  status: OrderStatus;
  totalCents: number;
  currency: string;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
  history?: StatusChange[];
}

export type PaymentMethod = "mock_success" | "mock_decline";

export interface Payment {
  id: string;
  orderId: string;
  amountCents: number;
  currency: string;
  status: "succeeded" | "failed";
  method: string;
  failureReason: string | null;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  orderId?: string;
  createdAt: string;
}
