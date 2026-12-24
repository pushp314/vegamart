import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import {
  extractStorefrontSlugFromPathname,
  isStorefrontPathname,
  isVendorPersonalStoreEligible,
  useStorefrontScopeController,
} from "@/context/storefront-context";

/**
 * Keeps `<link rel="manifest">`, `<link rel="apple-touch-icon">`, and
 * `<meta name="apple-mobile-web-app-title">` synchronized across client-side
 * navigation between the main Vegamart PWA and vendor personal storefronts.
 */
export function PwaHeadSync() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const scopeCtrl = useStorefrontScopeController();
  const session = scopeCtrl?.session ?? null;

  useEffect(() => {
    if (typeof document === "undefined") return;

    const inStorefront = isStorefrontPathname(pathname);
    const routeSlug = extractStorefrontSlugFromPathname(pathname);
    const currentManifestHref =
      document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href") || "";

    // During SSR hydration on /store/:slug/, StorefrontLayoutRoute's useEffect may
    // run after PwaHeadSync's first effect. Never downgrade a server-rendered
    // vendor manifest back to /manifest.webmanifest while session is hydrating.
    if (inStorefront && routeSlug && !session && currentManifestHref.startsWith("/store/")) {
      return;
    }

    const activeVendor =
      inStorefront &&
      routeSlug &&
      session?.vendorSlug === routeSlug &&
      isVendorPersonalStoreEligible(session.vendor)
        ? session.vendor
        : null;

    const encodedSlug = activeVendor
      ? encodeURIComponent(activeVendor.slug || routeSlug!)
      : inStorefront && routeSlug && currentManifestHref.startsWith("/store/")
        ? encodeURIComponent(routeSlug)
        : null;
    const manifestHref = encodedSlug
      ? `/store/${encodedSlug}/manifest.webmanifest`
      : "/manifest.webmanifest";
    const appleIconHref = encodedSlug
      ? `/store/${encodedSlug}/logo?size=192`
      : "/icons/apple-touch-icon.png";
    const icon192Href = encodedSlug ? `/store/${encodedSlug}/logo?size=192` : "/icons/icon-192.png";
    const icon512Href = encodedSlug ? `/store/${encodedSlug}/logo?size=512` : "/icons/icon-512.png";
    const appleTitle = activeVendor ? activeVendor.business_name : "Vegamart";

    let manifestEl = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifestEl) {
      manifestEl = document.createElement("link");
      manifestEl.rel = "manifest";
      document.head.appendChild(manifestEl);
    }
    if (manifestEl.getAttribute("href") !== manifestHref) {
      manifestEl.setAttribute("href", manifestHref);
    }

    const appleIconEl = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleIconEl && appleIconEl.getAttribute("href") !== appleIconHref) {
      appleIconEl.setAttribute("href", appleIconHref);
    }

    document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]').forEach((el) => {
      const sizes = el.getAttribute("sizes");
      const targetHref = sizes === "512x512" ? icon512Href : icon192Href;
      if (el.getAttribute("href") !== targetHref) {
        el.setAttribute("href", targetHref);
      }
    });

    const imageSrcHref = encodedSlug
      ? `https://vegamart.in/store/${encodedSlug}/logo?size=512`
      : "https://vegamart.in/icons/icon-512.png";
    document.querySelectorAll<HTMLLinkElement>('link[rel="image_src"]').forEach((el) => {
      if (el.getAttribute("href") !== imageSrcHref) {
        el.setAttribute("href", imageSrcHref);
      }
    });

    let appleTitleEl = document.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-title"]',
    );
    if (!appleTitleEl) {
      appleTitleEl = document.createElement("meta");
      appleTitleEl.name = "apple-mobile-web-app-title";
      document.head.appendChild(appleTitleEl);
    }
    if (appleTitleEl.getAttribute("content") !== appleTitle) {
      appleTitleEl.setAttribute("content", appleTitle);
    }
  }, [pathname, session]);

  return null;
}
