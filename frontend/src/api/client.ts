/**
 * API CLIENT - every request to the backend goes through `api()`.
 *
 * It takes care of:
 *   1. the base URL (/api in development via the Vite proxy, VITE_API_URL in production)
 *   2. adding "Authorization: Bearer <access token>"
 *   3. turning error responses into ApiError objects with the backend's error code
 *   4. SILENT TOKEN REFRESH: the access token lives only 15 minutes. When a request
 *      gets 401, we use the refresh token to get a new pair and retry ONCE -
 *      the user never notices.
 *
 * WHERE DO THE TOKENS LIVE? (security trade-off, good interview topic)
 *   - access token: in a JS variable (memory). Gone on reload, never in storage.
 *   - refresh token: in localStorage, so a reload keeps you logged in.
 *     Risk: if an attacker ever runs JavaScript on our page (XSS), they can read
 *     localStorage. The stronger design is an httpOnly, Secure, SameSite cookie set
 *     by the auth service (JavaScript can't read it at all) - noted as a future
 *     improvement. Our defences meanwhile: React escapes all rendered text, we
 *     never use dangerouslySetInnerHTML, product image URLs must be http(s)
 *     (checked by the product service), and refresh tokens ROTATE with reuse
 *     detection, so a stolen one is detected the next time either party uses it.
 */

import type { Tokens } from "./types";

const BASE_URL = (import.meta.env.VITE_API_URL ?? "/api").replace(/\/$/, "");
const REFRESH_KEY = "shopsphere.refreshToken";

/** An error response from the API: { error: { code, message, details } }. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    /** The full response body (e.g. a declined payment also returns the payment). */
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// ------------------------------------------------------------------- tokens

let accessToken: string | null = null;
let onSessionExpired: () => void = () => undefined;

export const tokenStore = {
  getRefreshToken: () => localStorage.getItem(REFRESH_KEY),
  set(tokens: Tokens) {
    accessToken = tokens.accessToken;
    localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
  },
  clear() {
    accessToken = null;
    localStorage.removeItem(REFRESH_KEY);
  },
  hasAccessToken: () => accessToken !== null,
};

/** The auth context registers what to do when the session can't be renewed. */
export function setSessionExpiredHandler(handler: () => void): void {
  onSessionExpired = handler;
}

// ------------------------------------------------------------------- refresh

/**
 * SINGLE-FLIGHT REFRESH: if 5 requests fail with 401 at once, they must share ONE
 * refresh call. Five refreshes with the same token would look like token theft
 * to the auth service (reuse detection) and log the user out.
 */
let refreshInFlight: Promise<boolean> | null = null;

export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= withCrossTabLock(doRefresh).finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/**
 * Two TABS refreshing at the same moment have the same problem. The Web Locks API
 * makes them take turns. The tab that waited then reads the NEWEST refresh token
 * (written to localStorage by the other tab), so no token is ever used twice.
 */
function withCrossTabLock<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request("shopsphere-token-refresh", work);
  }
  return work();
}

async function doRefresh(): Promise<boolean> {
  const refreshToken = tokenStore.getRefreshToken();
  if (!refreshToken) return false;
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      // Only a definite "no" from the auth service ends the session. A 5xx or
      // 429 is temporary: keep the token and let the user try again.
      if (res.status === 400 || res.status === 401) tokenStore.clear();
      return false;
    }
    tokenStore.set((await res.json()) as Tokens);
    return true;
  } catch {
    return false; // network error: keep the token, maybe we're just offline
  }
}

// ------------------------------------------------------------------- requests

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  /** Set false for login/register: no token, no refresh-and-retry. */
  auth?: boolean;
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.auth !== false && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  try {
    return await fetch(`${BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection.");
  }
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let res = await send(path, options);

  // 401 on an authenticated call: refresh once, then retry the original request.
  if (res.status === 401 && options.auth !== false && tokenStore.getRefreshToken()) {
    if (await refreshSession()) {
      res = await send(path, options);
    } else if (!tokenStore.getRefreshToken()) {
      onSessionExpired();
    }
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const data: unknown = text ? safeJson(text) : undefined;

  if (!res.ok) {
    const error = (data as { error?: { code?: string; message?: string; details?: unknown } })
      ?.error;
    throw new ApiError(
      res.status,
      error?.code ?? `HTTP_${res.status}`,
      error?.message ?? `Request failed (${res.status})`,
      error?.details,
      data,
    );
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** A user-friendly message for any thrown error. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "VALIDATION_ERROR" && Array.isArray(err.details) && err.details[0]) {
      const first = err.details[0] as { field?: string; message?: string };
      return `${first.field ?? "Input"}: ${first.message ?? err.message}`;
    }
    if (err.status === 429) return "Too many requests - please wait a moment and try again.";
    return err.message;
  }
  return err instanceof Error ? err.message : "Something went wrong";
}
