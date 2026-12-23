import React, { createContext, useContext, useState, useCallback, useMemo } from "react";
import { useRouterState } from "@tanstack/react-router";
import type { Vendor } from "@/types";

export interface StorefrontSession {
  vendorSlug: string;
  vendor: Vendor;
}

interface StorefrontContextValue {
  vendorSlug: string;
  vendor: Vendor;
  basePath: string;
  storePath: (subPath?: string) => string;
  isStorefront: true;
}

interface StorefrontScopeManagerValue {
  session: StorefrontSession | null;
  setSession: (next: StorefrontSession | null) => void;
}

const StorefrontScopeContext = createContext<StorefrontScopeManagerValue | undefined>(undefined);
const StorefrontContext = createContext<StorefrontContextValue | undefined>(undefined);

const PENDING_AUTH_REDIRECT_KEY = "vegamart_pending_auth_redirect";

export function buildStorefrontPath(vendorSlug: string, subPath = ""): string {
  const normalizedSlug = vendorSlug.replace(/^\/+|\/+$/g, "");
  if (!subPath || subPath === "/") {
    return `/store/${normalizedSlug}/`;
  }
  const normalizedSub = subPath.startsWith("/") ? subPath : `/${subPath}`;
  return `/store/${normalizedSlug}${normalizedSub}`;
}

export function isStorefrontPathname(pathname: string): boolean {
  return pathname === "/store" || pathname.startsWith("/store/");
}

export function extractStorefrontSlugFromPathname(pathname: string): string | null {
  const match = pathname.match(/^\/store\/([^/]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export function isVendorPersonalStoreEligible(vendor?: Partial<Vendor> | null): boolean {
  if (!vendor) return false;
  const status = String(vendor.status || "approved").toLowerCase();
  if (status !== "approved") return false;
  return Boolean(vendor.personal_store_eligible ?? vendor.personal_store_enabled);
}

export function buildShareVendorUrl(origin: string, vendor?: Partial<Vendor> | null): string {
  if (!vendor) return origin;
  if (isVendorPersonalStoreEligible(vendor) && vendor.slug) {
    return `${origin}${buildStorefrontPath(vendor.slug)}`;
  }
  return `${origin}/vendors/${vendor.id || vendor.slug || ""}`;
}

export function buildShareProductUrl(
  origin: string,
  productId: string,
  vendor?: Partial<Vendor> | null,
): string {
  if (isVendorPersonalStoreEligible(vendor) && vendor?.slug) {
    return `${origin}${buildStorefrontPath(vendor.slug, `/products/${productId}`)}`;
  }
  return `${origin}/products/${productId}`;
}

export function setPendingAuthRedirect(path: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!path || !path.startsWith("/") || path.startsWith("//")) {
      sessionStorage.removeItem(PENDING_AUTH_REDIRECT_KEY);
      return;
    }
    sessionStorage.setItem(PENDING_AUTH_REDIRECT_KEY, path);
  } catch {
    // Ignore storage errors
  }
}

export function consumePendingAuthRedirect(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const val = sessionStorage.getItem(PENDING_AUTH_REDIRECT_KEY);
    if (!val) return null;
    sessionStorage.removeItem(PENDING_AUTH_REDIRECT_KEY);
    if (!val.startsWith("/") || val.startsWith("//")) return null;
    return val;
  } catch {
    return null;
  }
}

export function StorefrontScopeProvider({ children }: { children: React.ReactNode }) {
  const [session, setSessionState] = useState<StorefrontSession | null>(null);

  const setSession = useCallback((next: StorefrontSession | null) => {
    setSessionState((prev) => {
      if (
        prev?.vendorSlug === next?.vendorSlug &&
        prev?.vendor?.id === next?.vendor?.id &&
        prev?.vendor?.personal_store_enabled === next?.vendor?.personal_store_enabled &&
        prev?.vendor?.status === next?.vendor?.status
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const value = useMemo(() => ({ session, setSession }), [session, setSession]);

  return (
    <StorefrontScopeContext.Provider value={value}>{children}</StorefrontScopeContext.Provider>
  );
}

export function useStorefrontScopeController() {
  return useContext(StorefrontScopeContext);
}

export function StorefrontProvider({
  vendor,
  vendorSlug,
  children,
}: {
  vendor: Vendor;
  vendorSlug: string;
  children: React.ReactNode;
}) {
  const value = useMemo<StorefrontContextValue>(
    () => ({
      vendor,
      vendorSlug,
      basePath: buildStorefrontPath(vendorSlug),
      storePath: (subPath?: string) => buildStorefrontPath(vendorSlug, subPath),
      isStorefront: true,
    }),
    [vendor, vendorSlug],
  );

  return <StorefrontContext.Provider value={value}>{children}</StorefrontContext.Provider>;
}

/**
 * Returns the active storefront context when rendering inside `/store/$vendorSlug/...`,
 * or `null` in normal marketplace browsing.
 * Also guards against stale root-scope state by verifying the current route pathname.
 */
export function useOptionalStorefront(): StorefrontContextValue | null {
  const inner = useContext(StorefrontContext);
  const scopeCtrl = useContext(StorefrontScopeContext);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  if (inner) return inner;

  if (!isStorefrontPathname(pathname)) {
    return null;
  }

  const routeSlug = extractStorefrontSlugFromPathname(pathname);
  const session = scopeCtrl?.session;
  if (!routeSlug || !session || session.vendorSlug !== routeSlug) {
    return null;
  }

  return {
    vendorSlug: session.vendorSlug,
    vendor: session.vendor,
    basePath: buildStorefrontPath(session.vendorSlug),
    storePath: (subPath?: string) => buildStorefrontPath(session.vendorSlug, subPath),
    isStorefront: true,
  };
}
