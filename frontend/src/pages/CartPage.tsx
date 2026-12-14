/**
 * CART + CHECKOUT.
 *
 * Prices shown here come LIVE from the product service (the cart service
 * re-reads them), and the final price is decided by the SERVER at checkout -
 * the browser never sends a price, so it can't be tampered with.
 *
 * Checkout creates the order (stock is reserved) and takes the user to the
 * order page, where they pay.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { errorMessage } from "../api/client";
import { cartApi, orderApi } from "../api/endpoints";
import type { Cart, CartItem } from "../api/types";
import { EmptyState, ErrorBox, ProductImage, Spinner } from "../components/ui";
import { formatMoney } from "../lib/format";

export function CartPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const cart = useQuery({ queryKey: ["cart"], queryFn: cartApi.get });

  const onCartChanged = (updated: Cart) => queryClient.setQueryData(["cart"], updated);
  const onError = (err: unknown) => setError(errorMessage(err));

  const checkout = useMutation({
    mutationFn: orderApi.checkout,
    onSuccess: (order) => {
      // The server emptied the cart and changed stock: refresh those caches.
      queryClient.invalidateQueries({ queryKey: ["cart"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      navigate(`/orders/${order.id}`);
    },
    onError,
  });

  if (cart.isPending) return <Spinner label="Loading your cart..." />;
  if (cart.isError)
    return <ErrorBox message={errorMessage(cart.error)} onRetry={() => cart.refetch()} />;
  if (cart.data.items.length === 0) {
    return (
      <EmptyState title="Your cart is empty">
        <Link to="/" className="btn-primary">
          Browse products
        </Link>
      </EmptyState>
    );
  }

  const unavailable = cart.data.items.some((item) => !item.inStock);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <section>
        <h1 className="mb-4 text-2xl font-bold">Your cart</h1>
        {error && (
          <div className="mb-4">
            <ErrorBox message={error} />
          </div>
        )}
        <ul className="card divide-y divide-slate-100">
          {cart.data.items.map((item) => (
            <CartRow
              key={item.productId}
              item={item}
              onChanged={onCartChanged}
              onError={onError}
              clearError={() => setError(null)}
            />
          ))}
        </ul>
      </section>

      <aside className="card h-fit p-6">
        <h2 className="text-lg font-semibold">Summary</h2>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">Items</dt>
            <dd>{cart.data.itemCount}</dd>
          </div>
          <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatMoney(cart.data.totalCents)}</dd>
          </div>
        </dl>
        {unavailable && (
          <p className="mt-4 text-sm text-amber-700">
            Some items don't have enough stock. Lower the quantity to continue.
          </p>
        )}
        <button
          className="btn-primary mt-6 w-full"
          disabled={checkout.isPending || unavailable}
          onClick={() => {
            setError(null);
            checkout.mutate();
          }}
        >
          {checkout.isPending ? "Placing order..." : "Place order"}
        </button>
        <p className="mt-3 text-xs text-slate-500">You'll pay on the next screen.</p>
      </aside>
    </div>
  );
}

function CartRow({
  item,
  onChanged,
  onError,
  clearError,
}: {
  item: CartItem;
  onChanged: (cart: Cart) => void;
  onError: (err: unknown) => void;
  clearError: () => void;
}) {
  const setQuantity = useMutation({
    mutationFn: (quantity: number) => cartApi.setQuantity(item.productId, quantity),
    onMutate: clearError,
    onSuccess: onChanged,
    onError,
  });
  const remove = useMutation({
    mutationFn: () => cartApi.remove(item.productId),
    onMutate: clearError,
    onSuccess: onChanged,
    onError,
  });
  const busy = setQuantity.isPending || remove.isPending;

  return (
    <li className="flex items-center gap-4 p-4">
      <ProductImage src={item.imageUrl} alt={item.name} className="h-16 w-16 rounded-lg" />
      <div className="flex-1">
        <p className="font-medium">{item.name}</p>
        <p className="text-sm text-slate-500">{formatMoney(item.priceCents)} each</p>
        {!item.inStock && <p className="text-xs text-amber-700">Not enough stock</p>}
      </div>
      <div className="flex items-center gap-1" aria-label={`Quantity of ${item.name}`}>
        <button
          className="btn-secondary px-3"
          disabled={busy || item.quantity <= 1}
          onClick={() => setQuantity.mutate(item.quantity - 1)}
          aria-label="Decrease quantity"
        >
          -
        </button>
        <span className="w-8 text-center text-sm">{item.quantity}</span>
        <button
          className="btn-secondary px-3"
          disabled={busy || item.quantity >= 99}
          onClick={() => setQuantity.mutate(item.quantity + 1)}
          aria-label="Increase quantity"
        >
          +
        </button>
      </div>
      <p className="w-24 text-right font-semibold">{formatMoney(item.lineTotalCents)}</p>
      <button
        className="text-sm text-slate-400 hover:text-red-600"
        disabled={busy}
        onClick={() => remove.mutate()}
      >
        Remove
      </button>
    </li>
  );
}
