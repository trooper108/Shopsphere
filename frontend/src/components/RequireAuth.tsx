/**
 * ROUTE GUARDS: wrap pages that need a logged-in user (or an admin).
 *
 * IMPORTANT: this is only for USER EXPERIENCE (redirect to login instead of a
 * broken page). It is NOT security - anyone can edit JavaScript in their browser.
 * The real protection is on the server: the gateway and services check the JWT
 * and the role on every request.
 */

import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { EmptyState, Spinner } from "./ui";

export function RequireAuth({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === "loading") return <Spinner label="Restoring your session..." />;
  if (!user) {
    // Remember where they wanted to go, so login can send them back there.
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  if (admin && user.role !== "admin") {
    return <EmptyState title="Admins only">This page needs an admin account.</EmptyState>;
  }
  return children;
}
