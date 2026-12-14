/**
 * ONE ORDER: items, status timeline, payment and cancellation.
 *
 * EVENTUAL CONSISTENCY in the UI: after a successful payment, the ORDER service
 * marks the order "paid" a moment later, when it receives the payment.succeeded
 * event from RabbitMQ. So right after paying, the order may still say "pending".
 * We show "Confirming payment..." and poll the order every second until it's paid.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError, errorMessage } from "../api/client";
import { orderApi, paymentApi } from "../api/endpoints";
import type { Order, Payment, PaymentMethod } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { ErrorBox, Spinner, StatusBadge } from "../components/ui";
import { formatDate, formatMoney, shortId } from "../lib/format";

export function OrderDetailPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();

  const payments = useQuery({
    queryKey: ["payments", id],
    queryFn: () => paymentApi.list(id),
  });
  const hasSucceededPayment = payments.data?.items.some((p) => p.status === "succeeded") ?? false;

  const order = useQuery({
    queryKey: ["order", id],
    queryFn: () => orderApi.get(id),
    // Poll while we wait for the payment.succeeded event to update the order.
    refetchInterval: (query) =>
      hasSucceededPayment && query.state.data?.status === "pending" ? 1000 : false,
  });

  // When the status changes (e.g. pending -> paid via the event), the matching
  // notification was created by the same event flow: refresh the bell now
  // instead of waiting for its next 15-second poll.
  const currentStatus = order.data?.status;
  useEffect(() => {
    if (currentStatus) {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
    }
  }, [currentStatus, queryClient]);

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ["order", id] });
    queryClient.invalidateQueries({ queryKey: ["payments", id] });
    queryClient.invalidateQueries({ queryKey: ["orders"] });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  if (order.isPending) return <Spinner label="Loading order..." />;
  if (order.isError) {
    // The API answers 404 both for missing orders and other users' orders (no IDOR leak).
    const notFound = order.error instanceof ApiError && order.error.status === 404;
    return (
      <ErrorBox
        message={notFound ? "Order not found." : errorMessage(order.error)}
        onRetry={notFound ? undefined : () => order.refetch()}
      />
    );
  }

  const o = order.data;
  const confirming = o.status === "pending" && hasSucceededPayment;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <section className="space-y-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/orders" className="text-sm text-brand-600 hover:underline">
            ← My orders
          </Link>
          <h1 className="text-2xl font-bold">Order {shortId(o.id)}</h1>
          <StatusBadge status={o.status} />
        </div>

        <div className="card">
          <ul className="divide-y divide-slate-100">
            {o.items.map((item) => (
              <li key={item.productId} className="flex justify-between gap-4 p-4 text-sm">
                <span>
                  {item.name} <span className="text-slate-400">× {item.quantity}</span>
                </span>
                <span className="font-medium">{formatMoney(item.lineTotalCents)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between border-t border-slate-200 p-4 font-semibold">
            <span>Total</span>
            <span>{formatMoney(o.totalCents)}</span>
          </div>
        </div>

        <Timeline order={o} />
      </section>

      <aside className="space-y-4">
        {confirming && (
          <div className="card flex items-center gap-3 p-4 text-sm text-blue-700" role="status">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600" />
            Payment received - confirming your order...
          </div>
        )}
        {o.status === "pending" && !hasSucceededPayment && (
          <PaymentPanel order={o} onDone={refreshAll} />
        )}
        <CancelPanel order={o} onDone={refreshAll} />
        <PaymentHistory payments={payments.data?.items ?? []} />
      </aside>
    </div>
  );
}

function PaymentPanel({ order, onDone }: { order: Order; onDone: () => void }) {
  const [method, setMethod] = useState<PaymentMethod>("mock_success");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  // One key per payment ATTEMPT. Retrying the same attempt (double click, network
  // error) reuses it, so the server can't charge twice.
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());

  const pay = useMutation({
    mutationFn: () => paymentApi.pay(order.id, method, attemptKey),
    onSuccess: () => {
      setResult({ ok: true, text: "Payment successful!" });
      onDone();
    },
    onError: (err) => {
      setResult({ ok: false, text: errorMessage(err) });
      // A DEFINITE answer (declined, already paid...) ends this attempt: the next
      // click is a NEW attempt and needs a new key - reusing the old key would
      // just replay the stored "declined" response. Network errors and 5xx keep
      // the key, because we don't know whether the charge happened.
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 409) {
        setAttemptKey(crypto.randomUUID());
      }
      onDone();
    },
  });

  return (
    <div className="card p-5">
      <h2 className="font-semibold">Pay {formatMoney(order.totalCents)}</h2>
      <p className="mt-1 text-xs text-slate-500">
        Simulated payment - choose how the "card" should behave.
      </p>
      <fieldset className="mt-4 space-y-2 text-sm">
        <legend className="sr-only">Payment method</legend>
        {(
          [
            ["mock_success", "Test card - always succeeds"],
            ["mock_decline", "Test card - always declined"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="method"
              value={value}
              checked={method === value}
              onChange={() => setMethod(value)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <button
        className="btn-primary mt-4 w-full"
        disabled={pay.isPending}
        onClick={() => {
          setResult(null);
          pay.mutate();
        }}
      >
        {pay.isPending ? "Processing..." : "Pay now"}
      </button>
      {result && (
        <p
          className={`mt-3 text-sm ${result.ok ? "text-green-600" : "text-red-600"}`}
          role="status"
        >
          {result.text}
        </p>
      )}
    </div>
  );
}

function CancelPanel({ order, onDone }: { order: Order; onDone: () => void }) {
  const { user } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: () => orderApi.cancel(order.id, "Cancelled by customer"),
    onSuccess: onDone,
    onError: (err) => setError(errorMessage(err)),
  });

  // Mirror the backend rule so we never show a button that can only fail:
  // customers may cancel PENDING orders; staff may also cancel PAID ones (refund).
  // (The server still enforces this - hiding a button is UX, not security.)
  const isAdmin = user?.role === "admin";
  const cancellable = order.status === "pending" || (isAdmin && order.status === "paid");
  if (!cancellable) return null;
  return (
    <div className="card p-5">
      <button
        className="btn-danger w-full"
        disabled={cancel.isPending}
        onClick={() => {
          if (window.confirm("Cancel this order? The items go back into stock.")) cancel.mutate();
        }}
      >
        {cancel.isPending ? "Cancelling..." : "Cancel order"}
      </button>
      {order.status === "paid" && (
        <p className="mt-2 text-xs text-slate-500">A refund would be issued for paid orders.</p>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}

function Timeline({ order }: { order: Order }) {
  const { user } = useAuth();
  const history = order.history ?? [];
  const who = (changedBy: string) =>
    changedBy === "system" ? "automatically" : changedBy === user?.id ? "by you" : "by staff";

  return (
    <div className="card p-5">
      <h2 className="mb-4 font-semibold">Status history</h2>
      <ol className="space-y-4 border-l-2 border-slate-200 pl-5">
        {history.map((change, index) => (
          <li key={index} className="relative text-sm">
            <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full bg-brand-600" />
            <p className="font-medium capitalize">{change.to}</p>
            <p className="text-slate-500">
              {formatDate(change.at)} · {who(change.changedBy)}
            </p>
            {change.reason && <p className="text-slate-500">{change.reason}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function PaymentHistory({ payments }: { payments: Payment[] }) {
  if (payments.length === 0) return null;
  return (
    <div className="card p-5">
      <h2 className="mb-3 font-semibold">Payment attempts</h2>
      <ul className="space-y-2 text-sm">
        {payments.map((p) => (
          <li key={p.id} className="flex justify-between gap-2">
            <span className={p.status === "succeeded" ? "text-green-700" : "text-red-600"}>
              {p.status === "succeeded" ? "Succeeded" : `Failed: ${p.failureReason ?? "declined"}`}
            </span>
            <span className="text-slate-400">{formatDate(p.createdAt)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
