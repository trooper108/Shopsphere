/**
 * "THE SERVER IS WAKING UP" NOTICE
 *
 * The live demo's backend runs on Render's FREE plan, which puts the server to
 * sleep after 15 minutes without traffic. The first visitor after that waits
 * ~30-60 seconds while it boots. Without a message, that looks like a broken site.
 *
 * On page load we make one cheap public request. If it hasn't answered within
 * 3 seconds we show a friendly banner, and keep checking until the server responds.
 * Locally (or when the server is awake) the request answers in milliseconds and
 * the banner never appears.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { productApi } from "../api/endpoints";

const SHOW_AFTER_MS = 3_000;
const RETRY_EVERY_MS = 3_000;
const GIVE_UP_AFTER_MS = 120_000;

/** Resolves once the backend answers (any HTTP response counts as "awake"). */
async function waitForServer(signal: { cancelled: boolean }): Promise<void> {
  const deadline = Date.now() + GIVE_UP_AFTER_MS;
  while (!signal.cancelled && Date.now() < deadline) {
    try {
      await productApi.categories();
      return;
    } catch (err) {
      // 4xx still proves the server is up; 0 (network) and 5xx (still booting) don't.
      const status = (err as { status?: number }).status ?? 0;
      if (status >= 400 && status < 500) return;
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_EVERY_MS));
  }
}

export function ServerWakeBanner() {
  const [waking, setWaking] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    const signal = { cancelled: false };
    let wasSlow = false;
    const timer = setTimeout(() => {
      wasSlow = true;
      setWaking(true);
    }, SHOW_AFTER_MS);
    waitForServer(signal).finally(() => {
      clearTimeout(timer);
      if (signal.cancelled) return;
      setWaking(false);
      // Queries that ran out of retries while the server slept are stuck showing an
      // error. Now that it's awake, refetch everything on screen.
      if (wasSlow) void queryClient.invalidateQueries();
    });
    return () => {
      signal.cancelled = true;
      clearTimeout(timer);
    };
  }, [queryClient]);

  if (!waking) return null;
  return (
    <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center">
      <p className="text-sm text-amber-900">
        <span className="font-semibold">Waking up the server…</span> This demo runs on a free plan
        that sleeps when idle, so the first load can take up to a minute.
      </p>
    </div>
  );
}
