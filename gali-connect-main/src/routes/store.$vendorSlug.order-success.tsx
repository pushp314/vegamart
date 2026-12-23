import { createFileRoute, useSearch } from "@tanstack/react-router";
import { OrderSuccessContent } from "@/routes/order-success";

export const Route = createFileRoute("/store/$vendorSlug/order-success")({
  head: () => ({ meta: [{ title: "Order placed" }] }),
  validateSearch: (search: Record<string, unknown>): { orderId?: string } => ({
    orderId: (search.orderId as string) || undefined,
  }),
  component: StorefrontOrderSuccessPage,
});

function StorefrontOrderSuccessPage() {
  const { orderId } = useSearch({ from: "/store/$vendorSlug/order-success" });
  return <OrderSuccessContent orderId={orderId} />;
}
