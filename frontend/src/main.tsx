/**
 * ENTRY POINT: mounts React into <div id="root"> and sets up the "providers"
 * every page needs:
 *   QueryClientProvider - TanStack Query's cache for server data
 *   BrowserRouter       - URL-based navigation without full page reloads
 *   AuthProvider        - who is logged in
 * StrictMode runs extra checks in development (it renders twice on purpose to
 * surface bugs; production renders once).
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { ApiError } from "./api/client";
import { App } from "./App";
import { AuthProvider } from "./auth/AuthContext";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000, // data younger than 30 s is "fresh": no refetch needed
      // Retry network hiccups and 5xx, but never 4xx: a 404 or 403 won't fix itself.
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) &&
        failureCount < 3, // ~1 s, 2 s, 4 s apart: covers the few seconds while a waking
      // server's gateway is up but the services behind it are still starting.
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
