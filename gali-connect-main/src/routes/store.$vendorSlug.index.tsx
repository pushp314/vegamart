import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useOptionalStorefront } from "@/context/storefront-context";
import { VendorStorefrontContent } from "@/routes/vendors.$vendorId";

export const Route = createFileRoute("/store/$vendorSlug/")({
  validateSearch: (search: Record<string, unknown>): { product?: string; install?: string } => ({
    product: typeof search.product === "string" ? search.product : undefined,
    install: search.install !== undefined ? String(search.install) : undefined,
  }),
  component: StorefrontHomePage,
});

function StorefrontHomePage() {
  const storefront = useOptionalStorefront();
  const { product: pinnedProductId, install } = useSearch({ from: "/store/$vendorSlug/" });

  if (!storefront?.vendor) {
    return null;
  }

  return (
    <VendorStorefrontContent
      initialVendor={storefront.vendor}
      vendorId={storefront.vendor.id}
      pinnedProductId={pinnedProductId}
      autoOpenInstall={install === "1" || install === "true"}
    />
  );
}
