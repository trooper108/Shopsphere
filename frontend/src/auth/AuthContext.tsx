/**
 * AUTH STATE for the whole app, shared through React CONTEXT.
 *
 * Context = a way to give every component access to a value (here: the logged-in
 * user and login/logout functions) without passing it down through props.
 * Any component calls `useAuth()` to read it.
 *
 * On page load we try to RESTORE the session: if a refresh token is stored, we
 * exchange it for a fresh access token and load the profile. Until that's done,
 * status is "loading", so protected pages don't flash the login screen.
 */

import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { refreshSession, setSessionExpiredHandler, tokenStore } from "../api/client";
import { authApi } from "../api/endpoints";
import type { User } from "../api/types";

interface AuthState {
  user: User | null;
  status: "loading" | "ready";
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthState["status"]>("loading");

  /** Forget everything about the current user, including cached API data. */
  const resetSession = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  // Restore the session once, when the app starts.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // A free-tier server that's waking up can refuse connections or answer 5xx
        // for a while. refreshSession() only deletes the token when the server
        // REJECTS it (400/401), so as long as the token is still there, the failure
        // was temporary: keep trying for about a minute before giving up.
        for (let attempt = 0; attempt < 20 && !cancelled; attempt++) {
          if (!tokenStore.getRefreshToken()) break; // no session, or it was rejected
          if (await refreshSession()) {
            const { user: me } = await authApi.me();
            if (!cancelled) setUser(me);
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 3_000));
        }
      } catch {
        // Couldn't restore - just start logged out.
      } finally {
        if (!cancelled) setStatus("ready");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // If the API client can't renew the session (refresh token expired/revoked).
  useEffect(() => {
    setSessionExpiredHandler(resetSession);
  }, [resetSession]);

  // Logging out in ANOTHER tab removes the refresh token from localStorage.
  // The "storage" event tells this tab, so it logs out too.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "shopsphere.refreshToken" && event.newValue === null) {
        setUser(null);
        queryClient.clear();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await authApi.login(email, password);
      queryClient.clear(); // never show the previous user's cached data
      tokenStore.set(result);
      setUser(result.user);
    },
    [queryClient],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const result = await authApi.register(name, email, password);
      queryClient.clear();
      tokenStore.set(result);
      setUser(result.user);
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    const refreshToken = tokenStore.getRefreshToken();
    resetSession();
    // Revoke the refresh token on the server too. Best effort: even if this
    // request fails, the token is already gone from this browser.
    if (refreshToken) await authApi.logout(refreshToken).catch(() => undefined);
  }, [resetSession]);

  const value = useMemo(
    () => ({ user, status, login, register, logout }),
    [user, status, login, register, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}
