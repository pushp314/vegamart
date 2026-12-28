import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";

import appCss from "../styles.css?url";
import { registerServiceWorker } from "../lib/pwa";
import { initDeveloperCredits } from "../lib/branding";
import { BottomNav } from "../components/layout/bottom-nav";
import { Navbar } from "../components/layout/navbar";
import { SplashScreen } from "../components/system/splash-screen";
import { NetworkIndicator } from "../components/system/network-indicator";
import { InstallAppBanner } from "../components/system/install-app-banner";
import { ClientOnly } from "../components/system/client-only";
import { AuthProvider } from "../context/auth-context";
import { CartProvider } from "../context/cart-context";
import {
  StorefrontScopeProvider,
  isStorefrontPathname,
  isVendorPersonalStoreEligible,
} from "../context/storefront-context";
import type { Vendor } from "../types";
import { WishlistProvider } from "../context/wishlist-context";
import { GlobalNotificationAlertProvider } from "../components/notifications/GlobalNotificationAlertProvider";
import { CustomerLocationPromptModal } from "../components/marketplace/CustomerLocationPromptModal";
import { PwaHeadSync } from "../components/system/pwa-head-sync";
import { Toaster } from "../components/ui/sonner";
import { checkMaintenanceStatus } from "../lib/api";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: ({ matches }) => {
    const storeMatch = (
      matches as Array<{
        routeId?: string;
        loaderData?: { vendor?: Vendor | null; vendorSlug?: string };
      }>
    )?.find((m) => m.routeId === "/store/$vendorSlug");
    const storeVendor = storeMatch?.loaderData?.vendor;
    const storeEligible = Boolean(storeVendor && isVendorPersonalStoreEligible(storeVendor));
    const storeSlug = storeEligible
      ? storeVendor?.slug || storeMatch?.loaderData?.vendorSlug || null
      : null;
    const manifestHref = storeSlug
      ? `/store/${encodeURIComponent(storeSlug)}/manifest.webmanifest`
      : "/manifest.webmanifest";
    const appleIconHref = storeSlug
      ? `/store/${encodeURIComponent(storeSlug)}/logo?size=192`
      : "/icons/apple-touch-icon.png";
    const icon192Href = storeSlug
      ? `/store/${encodeURIComponent(storeSlug)}/logo?size=192`
      : "/icons/icon-192.png";
    const icon512Href = storeSlug
      ? `/store/${encodeURIComponent(storeSlug)}/logo?size=512`
      : "/icons/icon-512.png";
    const faviconHref = storeSlug
      ? `/store/${encodeURIComponent(storeSlug)}/logo?size=192`
      : "/favicon.ico";
    const imageSrcHref = storeSlug
      ? `https://vegamart.in/store/${encodeURIComponent(storeSlug)}/logo?size=512`
      : "https://vegamart.in/icons/icon-512.png";
    const ogUrl = storeSlug
      ? `https://vegamart.in/store/${encodeURIComponent(storeSlug)}/`
      : "https://vegamart.in";
    const pageTitle =
      storeEligible && storeVendor?.business_name
        ? storeVendor.business_name
        : "Vegamart — Discover Everything Around You";
    const siteName =
      storeEligible && storeVendor?.business_name ? storeVendor.business_name : "Vegamart";
    const pageDescription =
      storeEligible && storeVendor?.business_name
        ? `Order directly from ${storeVendor.business_name}.`
        : "India's hyperlocal marketplace connecting you with trusted local street vendors and neighbourhood shops. Fresh groceries, chai, street food and more — delivered in minutes.";
    const appleTitle =
      storeEligible && storeVendor?.business_name ? storeVendor.business_name : "Vegamart";

    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        { name: "apple-mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-status-bar-style", content: "default" },
        { name: "mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-title", content: appleTitle },
        { name: "theme-color", content: "#16a34a" },
        { title: pageTitle },
        {
          name: "description",
          content: pageDescription,
        },
        { name: "author", content: "Pushp Raj Sharma (pushpa.builds)" },
        { name: "creator", content: "Pushp Raj Sharma" },
        { name: "publisher", content: "Pushpa.builds" },
        { name: "developer", content: "Pushp Raj Sharma (https://pushp-portfolio.vercel.app/)" },
        { name: "theme-color", content: "#ffffff" },
        { property: "og:title", content: pageTitle },
        {
          property: "og:description",
          content: storeEligible && storeVendor?.business_name
            ? `Shop directly from ${storeVendor.business_name}.`
            : "Order from your favourite local vendors. Delivered in minutes.",
        },
        { property: "og:type", content: "website" },
        { property: "og:image", content: imageSrcHref },
        { property: "og:image:width", content: "512" },
        { property: "og:image:height", content: "512" },
        { property: "og:image:alt", content: `${siteName} logo` },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:image", content: imageSrcHref },
        { name: "twitter:title", content: siteName },
        {
          name: "twitter:description",
          content: storeEligible && storeVendor?.business_name
            ? `Order directly from ${storeVendor.business_name}.`
            : "Your neighbourhood, delivered.",
        },
        { property: "og:site_name", content: siteName },
        { property: "og:url", content: ogUrl },
        { name: "thumbnail", content: imageSrcHref },
      ],
      links: [
        { rel: "author", href: "/humans.txt" },
        { rel: "icon", href: faviconHref, type: storeSlug ? "image/png" : "image/x-icon" },
        { rel: "shortcut icon", href: faviconHref, type: storeSlug ? "image/png" : "image/x-icon" },
        { rel: "apple-touch-icon", href: appleIconHref },
        { rel: "icon", href: icon512Href, type: "image/png", sizes: "512x512" },
        { rel: "icon", href: icon192Href, type: "image/png", sizes: "192x192" },
        { rel: "image_src", href: imageSrcHref },
        { rel: "stylesheet", href: appCss },
        { rel: "manifest", href: manifestHref },
        { rel: "preconnect", href: "https://api.vegamart.in", crossOrigin: "anonymous" },
        { rel: "preconnect", href: "https://pub-7425c4e364b24633924ab534ee57f4c6.r2.dev", crossOrigin: "anonymous" },
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&family=DM+Sans:wght@400;500;600;700&display=swap",
        },
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isStorefront = isStorefrontPathname(pathname);
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "name": "Vegamart",
      "url": "https://vegamart.in",
      "logo": {
        "@type": "ImageObject",
        "url": "https://vegamart.in/icons/icon-512.png",
        "width": 512,
        "height": 512
      },
      "image": "https://vegamart.in/icons/icon-512.png"
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "name": "Vegamart",
      "url": "https://vegamart.in",
      "image": "https://vegamart.in/icons/icon-512.png"
    }
  ];

  return (
    <html lang="en">
      <head>
        <HeadContent />
        {!isStorefront && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
          />
        )}
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function AnimatedOutlet() {
  const key = useRouterState({ select: (s) => s.location.pathname });
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={key}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <Outlet />
      </motion.div>
    </AnimatePresence>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    registerServiceWorker();
    initDeveloperCredits();
  }, []);

  // Portal routes (vendor / delivery / admin) have their own chrome — hide the
  // customer-facing navbar & bottom nav so other roles only see their portal.
  // The /search page is a full-screen overlay with its own search header, so it
  // also hides the desktop navbar to avoid showing two search bars.
  const isPortalRoute =
    pathname.startsWith("/vendor/") ||
    pathname === "/vendor" ||
    pathname.startsWith("/delivery") ||
    pathname.startsWith("/admin");
  const isStorefrontRoute = isStorefrontPathname(pathname);
  const isFullScreenRoute = isPortalRoute || isStorefrontRoute || pathname.startsWith("/search");

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <StorefrontScopeProvider>
          <GlobalNotificationAlertProvider>
            <CartProvider>
              <WishlistProvider>
                <ClientOnly>
                  <PwaHeadSync />
                  <SplashScreen />
                  <NetworkIndicator />
                  <MaintenanceWatcher />
                </ClientOnly>
                {!isFullScreenRoute && <Navbar />}
                <AnimatedOutlet />
                {!isStorefrontRoute && (
                  <ClientOnly>
                    <InstallAppBanner />
                  </ClientOnly>
                )}
                {!isPortalRoute && !isStorefrontRoute && (
                  <ClientOnly>
                    <CustomerLocationPromptModal />
                  </ClientOnly>
                )}
                {!isPortalRoute && !isStorefrontRoute && <BottomNav />}
                <ClientOnly>
                  <Toaster position="top-center" />
                </ClientOnly>
              </WishlistProvider>
            </CartProvider>
          </GlobalNotificationAlertProvider>
        </StorefrontScopeProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function MaintenanceWatcher() {
  const { data: statusRes } = useQuery({
    queryKey: ["maintenanceStatus"],
    queryFn: () => checkMaintenanceStatus(),
    refetchInterval: 30000,
    retry: false,
  });

  useEffect(() => {
    if (
      statusRes?.success === true &&
      statusRes.data?.maintenance === true &&
      !window.location.pathname.startsWith("/maintenance")
    ) {
      window.location.assign("/maintenance");
    }
  }, [statusRes]);

  return null;
}
