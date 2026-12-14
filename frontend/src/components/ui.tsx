/**
 * Small, reusable UI pieces used across pages.
 */

import { useState } from "react";
import type { ReactNode } from "react";
import type { OrderStatus } from "../api/types";

export function Spinner({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-12 text-slate-500" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
      {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      className="flex items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
      role="alert"
    >
      <span>{message}</span>
      {onRetry && (
        <button className="btn-secondary" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card px-6 py-12 text-center">
      <p className="text-lg font-medium text-slate-800">{title}</p>
      {children && <div className="mt-3 text-sm text-slate-500">{children}</div>}
    </div>
  );
}

const STATUS_STYLES: Record<OrderStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  paid: "bg-blue-100 text-blue-800",
  shipped: "bg-indigo-100 text-indigo-800",
  delivered: "bg-green-100 text-green-800",
  cancelled: "bg-slate-200 text-slate-600",
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

/** Product image with a neutral placeholder when there's no URL or it fails to load. */
export function ProductImage({
  src,
  alt,
  className = "",
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const placeholder = (
    <div
      className={`flex items-center justify-center bg-gradient-to-br from-brand-50 to-slate-100 text-3xl font-bold text-brand-500 ${className}`}
      aria-hidden="true"
    >
      {alt.charAt(0).toUpperCase()}
    </div>
  );
  // Remember WHICH url failed: if the product's image changes, we try again.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return placeholder;
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      // Don't send our page URL to third-party image hosts.
      referrerPolicy="no-referrer"
      className={`object-cover ${className}`}
      onError={() => setFailedSrc(src)}
    />
  );
}
