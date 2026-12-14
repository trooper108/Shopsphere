/**
 * NOTIFICATION BELL: shows notifications created by the notification service
 * from RabbitMQ events (order placed, payment received, shipped...).
 *
 * POLLING: every 15 seconds we ask "anything new?". Simple and robust. The
 * real-time alternatives are WebSockets or Server-Sent Events (the server PUSHES
 * updates) - more efficient at scale, but more moving parts.
 *
 * "Unread" is tracked in this browser (localStorage) by remembering the newest
 * notification time the user has seen.
 */

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { notificationApi } from "../api/endpoints";
import { formatDate } from "../lib/format";

const SEEN_KEY = "shopsphere.notificationsSeenAt";

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(() => localStorage.getItem(SEEN_KEY) ?? "");
  const panelRef = useRef<HTMLDivElement>(null);

  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: notificationApi.list,
    refetchInterval: 15_000,
  });
  const items = data?.items ?? [];
  const unread = items.filter((n) => n.createdAt > seenAt).length;

  // Close the panel when clicking anywhere outside it.
  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && items[0]) {
      // Opening the panel marks everything as seen.
      localStorage.setItem(SEEN_KEY, items[0].createdAt);
      setSeenAt(items[0].createdAt);
    }
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        className="relative rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        onClick={toggle}
        aria-expanded={open}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
      >
        Alerts
        {unread > 0 && (
          <span className="ml-1.5 rounded-full bg-red-500 px-2 py-0.5 text-xs text-white">
            {unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 max-h-96 w-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Notifications</p>
          {items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">Nothing yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {items.map((n) => (
                <li key={n.id} className="px-4 py-3 text-sm">
                  <p className="font-medium text-slate-800">{n.title}</p>
                  <p className="mt-0.5 text-slate-600">{n.message}</p>
                  <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                    <span>{formatDate(n.createdAt)}</span>
                    {n.orderId && (
                      <Link
                        to={`/orders/${n.orderId}`}
                        className="text-brand-600 hover:underline"
                        onClick={() => setOpen(false)}
                      >
                        View order
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
