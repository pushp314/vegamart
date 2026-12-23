import { createFileRoute } from "@tanstack/react-router";
import { CheckoutContent } from "@/routes/checkout";

export const Route = createFileRoute("/store/$vendorSlug/checkout")({
  head: () => ({ meta: [{ title: "Store Checkout" }] }),
  component: CheckoutContent,
});
