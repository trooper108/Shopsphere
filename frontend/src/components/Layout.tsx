/**
 * PAGE LAYOUT: header (logo, navigation, cart count, notifications, account)
 * around the current page, which React Router renders into <Outlet />.
 */

import { useQuery } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { cartApi } from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { NotificationBell } from "./NotificationBell";
import { ServerWakeBanner } from "./ServerWakeBanner";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-2 text-sm font-medium ${
    isActive ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:text-slate-900"
  }`;

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // Cart badge. Only fetched when logged in; shares its cache with the cart page.
  const cart = useQuery({ queryKey: ["cart"], queryFn: cartApi.get, enabled: !!user });
  const itemCount = cart.data?.itemCount ?? 0;

  return (
    <div className="flex min-h-screen flex-col">
      <ServerWakeBanner />
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        {/* On phones the nav links wrap onto a second row (order-last + w-full);
            from the "sm" breakpoint up everything sits on one line. */}
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3">
          <Link
            to="/"
            className="mr-auto flex items-center gap-2 text-lg font-bold text-slate-900 sm:mr-4"
          >
            <span className="h-7 w-7 rounded-full bg-brand-600" aria-hidden="true" />
            ShopSphere
          </Link>

          <nav className="order-last flex w-full items-center gap-1 overflow-x-auto sm:order-none sm:w-auto sm:flex-1">
            <NavLink to="/" end className={navClass}>
              Products
            </NavLink>
            {user && (
              <NavLink to="/orders" className={navClass}>
                My orders
              </NavLink>
            )}
            {user?.role === "admin" && (
              <NavLink to="/admin" className={navClass}>
                Admin
              </NavLink>
            )}
          </nav>

          {user ? (
            <div className="flex items-center gap-2">
              <NotificationBell />
              <Link
                to="/cart"
                className="relative rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Cart
                {itemCount > 0 && (
                  <span className="ml-1.5 rounded-full bg-brand-600 px-2 py-0.5 text-xs text-white">
                    {itemCount}
                  </span>
                )}
              </Link>
              <span className="hidden text-sm text-slate-500 sm:inline">{user.name}</span>
              <button
                className="btn-secondary"
                onClick={async () => {
                  await logout();
                  navigate("/login");
                }}
              >
                Log out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link to="/login" className="btn-secondary">
                Log in
              </Link>
              <Link to="/register" className="btn-primary">
                Sign up
              </Link>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 py-6 text-center text-xs text-slate-500">
        ShopSphere demo - payments are simulated, no real money is involved.
      </footer>
    </div>
  );
}
