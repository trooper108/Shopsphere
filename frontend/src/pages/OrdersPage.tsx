/**
 * ORDER HISTORY: the user's orders, newest first, filterable by status.
 */

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../api/client";
import { orderApi } from "../api/endpoints";
import type { OrderStatus } from "../api/types";
import { EmptyState, ErrorBox, Spinner, StatusBadge } from "../components/ui";
import { formatDate, formatMoney, shortId } from "../lib/format";
import { Pagination } from "./ProductsPage";

export const STATUSES: OrderStatus[] = ["pending", "paid", "shipped", "delivered", "cancelled"];

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const status = (params.get("status") ?? "") as OrderStatus | "";
  const page = Math.max(1, Number(params.get("page")) || 1);

  const orders = useQuery({
    queryKey: ["orders", { status, page }],
    queryFn: () => orderApi.list({ page, status: status || undefined }),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">My orders</h1>
        <select
          className="input w-48"
          aria-label="Filter by status"
          value={status}
          onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {})}
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s} className="capitalize">
              {s}
            </option>
          ))}
        </select>
      </div>

      {orders.isPending ? (
        <Spinner label="Loading orders..." />
      ) : orders.isError ? (
        <ErrorBox message={errorMessage(orders.error)} onRetry={() => orders.refetch()} />
      ) : orders.data.items.length === 0 ? (
        <EmptyState title="No orders yet">
          <Link to="/" className="btn-primary">
            Start shopping
          </Link>
        </EmptyState>
      ) : (
        <>
          <ul className="card divide-y divide-slate-100">
            {orders.data.items.map((order) => (
              <li key={order.id}>
                <Link
                  to={`/orders/${order.id}`}
                  className="flex items-center gap-4 p-4 hover:bg-slate-50"
                >
                  <div className="flex-1">
                    <p className="font-medium">Order {shortId(order.id)}</p>
                    <p className="text-sm text-slate-500">
                      {formatDate(order.createdAt)} · {order.items.length} item
                      {order.items.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <StatusBadge status={order.status} />
                  <p className="w-28 text-right font-semibold">{formatMoney(order.totalCents)}</p>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            page={orders.data.page}
            totalPages={orders.data.totalPages}
            onChange={(p) => {
              const next = new URLSearchParams(params);
              next.set("page", String(p));
              setParams(next);
            }}
          />
        </>
      )}
    </div>
  );
}
