/**
 * PRODUCT LIST: search, category filter, sorting and pagination.
 *
 * The filters live in the URL (?q=mug&category=kitchen&page=2) instead of only in
 * React state. Benefits: the back button works, a filtered view can be shared as
 * a link, and a page reload keeps the filters.
 *
 * TanStack Query (useQuery) fetches and CACHES the data under a "query key".
 * Going back to a page you've seen shows it instantly from the cache, while
 * fresh data loads in the background.
 */

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { errorMessage } from "../api/client";
import { cartApi, productApi } from "../api/endpoints";
import type { Product } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { EmptyState, ErrorBox, ProductImage, Spinner } from "../components/ui";
import { formatMoney } from "../lib/format";

const SORTS = [
  { value: "", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

export function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "";
  const sort = params.get("sort") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [searchText, setSearchText] = useState(q);

  const products = useQuery({
    queryKey: ["products", { q, category, sort, page }],
    queryFn: () =>
      productApi.list({ q, category, sort: sort || (q ? "relevance" : ""), page, limit: 12 }),
    // Keep showing the current page while the next one loads (no flicker).
    placeholderData: keepPreviousData,
  });
  const categories = useQuery({ queryKey: ["categories"], queryFn: productApi.categories });

  /** Updates URL params; any filter change goes back to page 1. */
  function setFilter(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setFilter({ q: searchText.trim() });
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end">
        <form onSubmit={onSearch} className="flex flex-1 gap-2">
          <input
            className="input"
            type="search"
            placeholder="Search products..."
            aria-label="Search products"
            maxLength={100}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <button className="btn-primary">Search</button>
        </form>
        <select
          className="input md:w-48"
          aria-label="Category"
          value={category}
          onChange={(e) => setFilter({ category: e.target.value })}
        >
          <option value="">All categories</option>
          {categories.data?.map((c) => (
            <option key={c} value={c} className="capitalize">
              {c}
            </option>
          ))}
        </select>
        <select
          className="input md:w-52"
          aria-label="Sort by"
          value={sort}
          onChange={(e) => setFilter({ sort: e.target.value })}
        >
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {products.isPending ? (
        <Spinner label="Loading products..." />
      ) : products.isError ? (
        <ErrorBox message={errorMessage(products.error)} onRetry={() => products.refetch()} />
      ) : products.data.items.length === 0 ? (
        <EmptyState title="No products found">Try a different search or category.</EmptyState>
      ) : (
        <>
          <p className="mb-4 text-sm text-slate-500">
            {products.data.total} product{products.data.total === 1 ? "" : "s"}
            {q && ` matching "${q}"`}
          </p>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {products.data.items.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
          <Pagination
            page={products.data.page}
            totalPages={products.data.totalPages}
            onChange={(p) => setFilter({ page: String(p) })}
          />
        </>
      )}
    </div>
  );
}

function ProductCard({ product }: { product: Product }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // useMutation = a request that CHANGES data. On success we put the returned
  // cart straight into the cache, so the header badge updates instantly.
  const addToCart = useMutation({
    mutationFn: () => cartApi.add(product.id, 1),
    onSuccess: (cart) => {
      queryClient.setQueryData(["cart"], cart);
      setMessage({ ok: true, text: "Added to cart" });
    },
    onError: (err) => setMessage({ ok: false, text: errorMessage(err) }),
  });

  const outOfStock = product.stock === 0;

  return (
    <article className="card flex flex-col overflow-hidden">
      <ProductImage src={product.imageUrl} alt={product.name} className="h-44 w-full" />
      <div className="flex flex-1 flex-col p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-brand-600">
          {product.category}
        </p>
        <h2 className="mt-1 font-semibold text-slate-900">{product.name}</h2>
        <p className="mt-1 line-clamp-2 flex-1 text-sm text-slate-500">{product.description}</p>
        <div className="mt-4 flex items-center justify-between">
          <span className="text-lg font-bold">{formatMoney(product.priceCents)}</span>
          <span className={`text-xs ${product.stock < 5 ? "text-amber-600" : "text-slate-400"}`}>
            {outOfStock
              ? "Out of stock"
              : product.stock < 5
                ? `Only ${product.stock} left`
                : "In stock"}
          </span>
        </div>
        <button
          className="btn-primary mt-3"
          disabled={outOfStock || addToCart.isPending}
          onClick={() => {
            if (!user) {
              navigate("/login", { state: { from: "/" } });
              return;
            }
            setMessage(null);
            addToCart.mutate();
          }}
        >
          {addToCart.isPending ? "Adding..." : "Add to cart"}
        </button>
        {message && (
          <p
            className={`mt-2 text-xs ${message.ok ? "text-green-600" : "text-red-600"}`}
            role="status"
          >
            {message.text}
          </p>
        )}
      </div>
    </article>
  );
}

export function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav className="mt-8 flex items-center justify-center gap-3" aria-label="Pagination">
      <button className="btn-secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <span className="text-sm text-slate-600">
        Page {page} of {totalPages}
      </span>
      <button
        className="btn-secondary"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
