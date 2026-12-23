import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { api } from "@/lib/api";
import type { Product, Vendor } from "@/types";
import { ProductDetailContent } from "@/routes/products.$productId";

export const Route = createFileRoute("/store/$vendorSlug/products/$productId")({
  loader: async ({ params }) => {
    const vendorRes = await api.get<Vendor>(
      `/vendors/by-slug/${encodeURIComponent(params.vendorSlug)}`,
    );
    const vendor = vendorRes.success ? vendorRes.data : null;
    const query = vendor?.id ? `?vendor_id=${encodeURIComponent(vendor.id)}` : "";
    const prodRes = await api.get<Product>(`/products/${params.productId}${query}`);
    if (!prodRes.success || !prodRes.data) {
      throw notFound();
    }
    if (vendor?.id && prodRes.data.vendor_id !== vendor.id) {
      throw notFound();
    }
    return { product: prodRes.data };
  },
  head: ({ loaderData }) => {
    const p = loaderData?.product;
    return {
      meta: [
        { title: p ? `${p.name} — ${p.vendor?.business_name || "Store"}` : "Product" },
        { property: "og:image", content: p?.images?.[0]?.url ?? "" },
      ],
    };
  },
  component: StorefrontProductDetailPage,
  notFoundComponent: StorefrontProductNotFound,
});

function StorefrontProductNotFound() {
  const { vendorSlug } = Route.useParams();
  return (
    <div className="min-h-[60vh] grid place-items-center bg-background p-6">
      <div className="text-center space-y-3">
        <h1 className="font-display text-2xl font-bold">Product not found in this store</h1>
        <p className="text-xs text-muted-foreground">
          This item is unavailable or does not belong to this store.
        </p>
        <Link
          to="/store/$vendorSlug/"
          params={{ vendorSlug }}
          className="mt-2 inline-flex rounded-full bg-primary text-primary-foreground font-semibold text-sm h-11 px-5 items-center"
        >
          Back to store
        </Link>
      </div>
    </div>
  );
}

function StorefrontProductDetailPage() {
  const { product } = Route.useLoaderData();
  return <ProductDetailContent initialProduct={product} />;
}
