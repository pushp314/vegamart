import { createFileRoute } from "@tanstack/react-router";
import { OrdersContent } from "@/routes/orders";

export const Route = createFileRoute("/store/$vendorSlug/orders/")({
  head: () => ({ meta: [{ title: "Your Orders" }] }),
  component: OrdersContent,
});
