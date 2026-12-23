import { createFileRoute } from "@tanstack/react-router";
import { OrderHistoryContent } from "@/routes/orders.history";

export const Route = createFileRoute("/store/$vendorSlug/orders/history")({
  head: () => ({ meta: [{ title: "Order History" }] }),
  component: OrderHistoryContent,
});
