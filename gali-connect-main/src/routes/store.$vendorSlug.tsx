import { useEffect, useState } from "react";
import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { ArrowRight, Store } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Vendor } from "@/types";
import {
  isVendorPersonalStoreEligible,
  StorefrontProvider,
  useStorefrontScopeController,
} from "@/context/storefront-context";
import { isStandalonePwa } from "@/hooks/use-pwa-install";
import { StorefrontShell } from "@/components/storefront/StorefrontShell";

export const Route = createFileRoute("/store/$vendorSlug")({
  loader: async ({ params }) => {
    const res = await api.get<Vendor>(`/vendors/by-slug/${encodeURIComponent(params.vendorSlug)}`);
    if (!res.success || !res.data) {
      return { vendor: null as Vendor | null, vendorSlug: params.vendorSlug };
    }
    return { vendor: res.data, vendorSlug: params.vendorSlug };
  },
  head: ({ loaderData }) => {
    const vendor = loaderData?.vendor;
    const eligible = isVendorPersonalStoreEligible(vendor);
    return {
      meta: [
        {
          title:
            vendor && eligible
              ? vendor.business_name
              : vendor
                ? `${vendor.business_name} — Vegamart`
                : "Store Unavailable",
        },
      ],
    };
  },
  component: StorefrontLayoutRoute,
});

function StorefrontLayoutRoute() {
  const { vendor: initialVendor, vendorSlug } = Route.useLoaderData();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const scopeController = useStorefrontScopeController();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  const { data: liveVendorRes } = useQuery({
    queryKey: ["storefrontVendor", vendorSlug],
    queryFn: () => api.get<Vendor>(`/vendors/by-slug/${encodeURIComponent(vendorSlug)}`),
    initialData: initialVendor ? { success: true, data: initialVendor } : undefined,
    enabled: Boolean(vendorSlug),
    retry: false,
  });

  const vendor = liveVendorRes?.data ?? initialVendor;
  const isApproved = String(vendor?.status || "approved").toLowerCase() === "approved";
  const isEligible = Boolean(vendor && isApproved && isVendorPersonalStoreEligible(vendor));

  useEffect(() => {
    if (!scopeController) return;
    if (vendor && isEligible) {
      scopeController.setSession({ vendorSlug, vendor });
    } else {
      scopeController.setSession(null);
    }
    return () => {
      scopeController.setSession(null);
    };
  }, [scopeController, vendor, vendorSlug, isEligible]);

  // If the vendor exists and is approved, but personal storefront is disabled,
  // return ordinary links back to the normal VegaMart marketplace experience.
  const productRouteMatch = pathname.match(/^\/store\/[^/]+\/products\/([^/]+)/);
  const marketplaceFallbackUrl = productRouteMatch?.[1]
    ? `/products/${productRouteMatch[1]}`
    : vendor?.id
      ? `/vendors/${vendor.id}`
      : "/vendors";

  useEffect(() => {
    if (hydrated && vendor && isApproved && !isEligible && !isStandalonePwa()) {
      navigate({ to: marketplaceFallbackUrl as never, replace: true });
    }
  }, [hydrated, vendor, isApproved, isEligible, marketplaceFallbackUrl, navigate]);

  if (!vendor || !isApproved) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl border bg-card p-8 text-center shadow-soft space-y-4">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <Store className="h-8 w-8" />
          </div>
          <h1 className="font-display text-2xl font-bold text-foreground">
            Storefront Unavailable
          </h1>
          <p className="text-sm text-muted-foreground">
            This store could not be found or is currently suspended.
          </p>
        </div>
      </div>
    );
  }

  if (!isEligible) {
    const standalone = hydrated ? isStandalonePwa() : true;
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl border bg-card p-8 text-center shadow-soft space-y-4">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-amber-500/10 text-amber-600">
            <Store className="h-8 w-8" />
          </div>
          <h1 className="font-display text-xl font-bold text-foreground">
            {standalone ? "Store App Currently Unavailable" : "Personal Storefront Disabled"}
          </h1>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {standalone ? (
              <>
                The personal storefront for <strong>{vendor.business_name}</strong> is currently
                unavailable. Please contact the store owner if you need assistance.
              </>
            ) : (
              <>
                Personal storefront is currently disabled for{" "}
                <strong>{vendor.business_name}</strong>. Returning you to the standard Vegamart
                listing...
              </>
            )}
          </p>
          {hydrated && !standalone && (
            <a
              href={marketplaceFallbackUrl}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary text-primary-foreground px-5 py-3 text-xs font-bold shadow-sm hover:bg-primary/90"
            >
              Continue to Marketplace <ArrowRight className="h-4 w-4" />
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <StorefrontProvider vendor={vendor} vendorSlug={vendorSlug}>
      <StorefrontShell vendor={vendor} vendorSlug={vendorSlug}>
        <Outlet />
      </StorefrontShell>
    </StorefrontProvider>
  );
}
