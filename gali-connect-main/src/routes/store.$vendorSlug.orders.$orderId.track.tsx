import { createFileRoute } from "@tanstack/react-router";
import { OrderTrackContent } from "@/routes/orders.$orderId.track";

export const Route = createFileRoute("/store/$vendorSlug/orders/$orderId/track")({
  head: () => ({ meta: [{ title: "Track Order" }] }),
  component: StorefrontOrderTrackPage,
});

function StorefrontOrderTrackPage() {
  const { orderId } = Route.useParams();
  return <OrderTrackContent orderId={orderId} />;
}
