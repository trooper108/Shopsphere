/**
 * ADMIN: add products and move orders along their status flow.
 *
 * Reminder: hiding this page from normal users is only UX. The real protection
 * is server-side - the gateway rejects non-admin product writes (403) and the
 * order service checks the admin role again (defence in depth).
 */

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Link } from "react-router";
import { errorMessage } from "../api/client";
import { orderApi, productApi } from "../api/endpoints";
import type { Order, OrderStatus } from "../api/types";
import { ErrorBox, Spinner, StatusBadge } from "../components/ui";
import { formatDate, formatMoney, rupeesToCents, shortId } from "../lib/format";
import { STATUSES } from "./OrdersPage";
import { Pagination } from "./ProductsPage";

export function AdminPage() {
  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-bold">Admin</h1>
      <AddProductForm />
      <AllOrders />
    </div>
  );
}

const EMPTY_FORM = {
  name: "",
  description: "",
  price: "",
  category: "",
  imageUrl: "",
  stock: "10",
};

function AddProductForm() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const update =
    (field: keyof typeof form) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [field]: e.target.value });

  const create = useMutation({
    mutationFn: productApi.create,
    onSuccess: (product) => {
      setCreated(product.name);
      setForm(EMPTY_FORM);
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err) => setError(errorMessage(err)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setCreated(null);
    const priceCents = rupeesToCents(form.price);
    if (priceCents === null) {
      setError("Price must be a number like 499 or 499.50");
      return;
    }
    create.mutate({
      name: form.name.trim(),
      description: form.description.trim(),
      priceCents,
      category: form.category.trim(),
      imageUrl: form.imageUrl.trim(),
      stock: Number(form.stock),
    });
  }

  return (
    <section className="card p-6">
      <h2 className="mb-4 text-lg font-semibold">Add a product</h2>
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <div>
          <label className="label" htmlFor="p-name">
            Name
          </label>
          <input
            id="p-name"
            className="input"
            required
            maxLength={120}
            value={form.name}
            onChange={update("name")}
          />
        </div>
        <div>
          <label className="label" htmlFor="p-category">
            Category
          </label>
          <input
            id="p-category"
            className="input"
            required
            maxLength={50}
            value={form.category}
            onChange={update("category")}
          />
        </div>
        <div>
          <label className="label" htmlFor="p-price">
            Price (₹)
          </label>
          <input
            id="p-price"
            className="input"
            required
            inputMode="decimal"
            placeholder="499.00"
            value={form.price}
            onChange={update("price")}
          />
        </div>
        <div>
          <label className="label" htmlFor="p-stock">
            Stock
          </label>
          <input
            id="p-stock"
            className="input"
            type="number"
            min={0}
            max={1_000_000}
            required
            value={form.stock}
            onChange={update("stock")}
          />
        </div>
        <div className="md:col-span-2">
          <label className="label" htmlFor="p-image">
            Image URL (optional)
          </label>
          <input
            id="p-image"
            className="input"
            type="url"
            placeholder="https://..."
            value={form.imageUrl}
            onChange={update("imageUrl")}
          />
        </div>
        <div className="md:col-span-2">
          <label className="label" htmlFor="p-description">
            Description
          </label>
          <textarea
            id="p-description"
            className="input"
            rows={3}
            maxLength={2000}
            value={form.description}
            onChange={update("description")}
          />
        </div>
        <div className="flex items-center gap-4 md:col-span-2">
          <button className="btn-primary" disabled={create.isPending}>
            {create.isPending ? "Saving..." : "Add product"}
          </button>
          {created && (
            <p className="text-sm text-green-600" role="status">
              "{created}" was added.{" "}
              <Link to="/" className="underline">
                View products
              </Link>
            </p>
          )}
        </div>
        {error && (
          <div className="md:col-span-2">
            <ErrorBox message={error} />
          </div>
        )}
      </form>
    </section>
  );
}

/** Which manual status changes an admin may make (payment is never faked by hand). */
const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  pending: ["cancelled"],
  paid: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

function AllOrders() {
  const [status, setStatus] = useState<OrderStatus | "">("");
  const [page, setPage] = useState(1);
  const orders = useQuery({
    queryKey: ["orders", { scope: "all", status, page }],
    queryFn: () => orderApi.list({ scope: "all", status: status || undefined, page }),
    placeholderData: keepPreviousData,
  });

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">All orders</h2>
        <select
          className="input w-48"
          aria-label="Filter orders by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as OrderStatus | "");
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      {orders.isPending ? (
        <Spinner />
      ) : orders.isError ? (
        <ErrorBox message={errorMessage(orders.error)} onRetry={() => orders.refetch()} />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="p-3 font-medium">Order</th>
                  <th className="p-3 font-medium">Placed</th>
                  <th className="p-3 font-medium">Total</th>
                  <th className="p-3 font-medium">Status</th>
                  <th className="p-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.data.items.map((order) => (
                  <AdminOrderRow key={order.id} order={order} />
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={orders.data.page}
            totalPages={orders.data.totalPages}
            onChange={setPage}
          />
        </>
      )}
    </section>
  );
}

function AdminOrderRow({ order }: { order: Order }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: (to: OrderStatus) => orderApi.setStatus(order.id, to),
    onSuccess: () => {
      setError(null);
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["order", order.id] });
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const options = NEXT_STATUSES[order.status];

  return (
    <tr>
      <td className="p-3 font-mono">{shortId(order.id)}</td>
      <td className="p-3 text-slate-500">{formatDate(order.createdAt)}</td>
      <td className="p-3">{formatMoney(order.totalCents)}</td>
      <td className="p-3">
        <StatusBadge status={order.status} />
      </td>
      <td className="p-3">
        {options.length === 0 ? (
          <span className="text-slate-400">-</span>
        ) : (
          <div className="flex gap-2">
            {options.map((to) => (
              <button
                key={to}
                className={to === "cancelled" ? "btn-danger" : "btn-secondary"}
                disabled={change.isPending}
                onClick={() => change.mutate(to)}
              >
                Mark {to}
              </button>
            ))}
          </div>
        )}
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      </td>
    </tr>
  );
}
