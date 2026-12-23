import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ClipboardList,
  LogIn,
  LogOut,
  ShoppingBag,
  ShoppingCart,
  Store,
  User as UserIcon,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useCart } from "@/context/cart-context";
import { buildStorefrontPath } from "@/context/storefront-context";
import type { Vendor } from "@/types";
import { toast } from "sonner";

export function StorefrontShell({
  vendor,
  vendorSlug,
  children,
}: {
  vendor: Vendor;
  vendorSlug: string;
  children: React.ReactNode;
}) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, isAuthenticated, isGuest, logout } = useAuth();
  const { itemCount } = useCart();

  const homePath = buildStorefrontPath(vendorSlug);
  const productsPrefix = buildStorefrontPath(vendorSlug, "/products");
  const cartPath = buildStorefrontPath(vendorSlug, "/cart");
  const checkoutPrefix = buildStorefrontPath(vendorSlug, "/checkout");
  const ordersPath = buildStorefrontPath(vendorSlug, "/orders");
  const orderSuccessPrefix = buildStorefrontPath(vendorSlug, "/order-success");
  const historyPath = buildStorefrontPath(vendorSlug, "/orders/history");
  const loginPath = buildStorefrontPath(vendorSlug, "/login");
  const signupPath = buildStorefrontPath(vendorSlug, "/signup");

  const profileAny = (vendor as unknown as { profile?: { logo_url?: string } }).profile;
  const logoUrl = vendor.logo_url || profileAny?.logo_url || null;
  const isOpen = (vendor as unknown as { is_open?: boolean }).is_open !== false;
  const isLoggedInCustomer = isAuthenticated && !isGuest;

  const handleLogout = () => {
    logout();
    toast.success(`Signed out of ${vendor.business_name}`);
    navigate({ to: homePath });
  };

  const navTabs = [
    {
      id: "shop",
      label: "Shop",
      to: homePath,
      icon: Store,
      active:
        pathname === homePath ||
        pathname === homePath.slice(0, -1) ||
        pathname.startsWith(productsPrefix),
    },
    {
      id: "orders",
      label: "Orders",
      to: ordersPath,
      icon: ClipboardList,
      active:
        pathname.startsWith(ordersPath) ||
        pathname.startsWith(orderSuccessPrefix),
    },
    {
      id: "cart",
      label: "Cart",
      to: cartPath,
      icon: ShoppingCart,
      badge: itemCount,
      active: pathname.startsWith(cartPath) || pathname.startsWith(checkoutPrefix),
    },
  ];

  const hideBottomBar =
    pathname.startsWith(checkoutPrefix) ||
    pathname.includes("/track") ||
    pathname.startsWith(loginPath) ||
    pathname.startsWith(signupPath);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Storefront Header (100% Vendor-Branded — Marketplace Navigation Hidden) */}
      <header className="sticky top-0 z-40 w-full bg-background/90 backdrop-blur border-b border-border">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 md:px-6 lg:px-8">
          <Link to={homePath} className="flex items-center gap-2.5 min-w-0">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={vendor.business_name}
                className="h-9 w-9 rounded-xl object-cover border border-border shrink-0"
              />
            ) : (
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white shrink-0">
                <Store className="h-5 w-5" />
              </span>
            )}
            <div className="min-w-0">
              <div className="font-display text-sm sm:text-base font-black truncate leading-tight">
                {vendor.business_name}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-bold">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    isOpen ? "bg-emerald-500" : "bg-rose-500"
                  }`}
                />
                <span className={isOpen ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600"}>
                  {isOpen ? "Open now" : "Closed"}
                </span>
              </div>
            </div>
          </Link>

          <nav aria-label="Storefront navigation" className="flex items-center gap-1.5 sm:gap-2">
            <Link
              to={homePath}
              className={`hidden md:inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                pathname === homePath ||
                pathname === homePath.slice(0, -1) ||
                pathname.startsWith(productsPrefix)
                  ? "bg-primary text-primary-foreground"
                  : "hover:bg-muted text-foreground"
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" /> Store
            </Link>

            <Link
              to={ordersPath}
              className={`hidden md:inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                pathname.startsWith(ordersPath)
                  ? "bg-primary text-primary-foreground"
                  : "hover:bg-muted text-foreground"
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" /> Orders
            </Link>

            <Link
              to={historyPath}
              className="hidden lg:inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            >
              History
            </Link>

            <Link
              to={cartPath}
              aria-label="Store cart"
              className={`relative inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition-colors ${
                pathname.startsWith(cartPath)
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card hover:bg-muted text-foreground border-border"
              }`}
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Cart</span>
              {itemCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white">
                  {itemCount > 99 ? "99+" : itemCount}
                </span>
              )}
            </Link>

            {isLoggedInCustomer ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-muted px-3 py-1.5 text-xs font-semibold text-foreground max-w-[130px] truncate">
                  <UserIcon className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{user?.name?.split(" ")[0] || "Account"}</span>
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </div>
            ) : (
              <Link
                to={loginPath}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-emerald-500 transition-colors shadow-xs"
              >
                <LogIn className="h-3.5 w-3.5" /> Sign in
              </Link>
            )}
          </nav>
        </div>
      </header>

      <div className="flex-1">{children}</div>

      {/* Storefront Mobile Bottom Navigation */}
      {!hideBottomBar && (
        <nav
          aria-label="Storefront primary navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-card border-t border-border pb-safe shadow-[0_-8px_30px_-15px_rgba(0,0,0,0.1)]"
        >
          <div className="flex justify-around items-center h-[68px] px-2">
            {navTabs.map((t) => {
              const Icon = t.icon;
              return (
                <Link
                  key={t.id}
                  to={t.to}
                  aria-current={t.active ? "page" : undefined}
                  className={`flex flex-col items-center justify-center gap-1 w-20 h-full transition-colors ${
                    t.active ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  <span className="relative">
                    <Icon className="h-5 w-5" strokeWidth={t.active ? 2.4 : 2} />
                    {t.badge && t.badge > 0 ? (
                      <span className="absolute -top-1.5 -right-2 bg-rose-600 text-white h-4 min-w-4 px-1 rounded-full flex items-center justify-center text-[9px] font-black border-2 border-background">
                        {t.badge > 99 ? "99+" : t.badge}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider">{t.label}</span>
                </Link>
              );
            })}
            {isLoggedInCustomer ? (
              <button
                type="button"
                onClick={handleLogout}
                className="flex flex-col items-center justify-center gap-1 w-20 h-full text-muted-foreground hover:text-foreground transition-colors"
              >
                <LogOut className="h-5 w-5" />
                <span className="text-[10px] font-bold uppercase tracking-wider">Logout</span>
              </button>
            ) : (
              <Link
                to={loginPath}
                aria-current={pathname.startsWith(loginPath) ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-1 w-20 h-full transition-colors ${
                  pathname.startsWith(loginPath) ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <LogIn className="h-5 w-5" />
                <span className="text-[10px] font-bold uppercase tracking-wider">Sign in</span>
              </Link>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
