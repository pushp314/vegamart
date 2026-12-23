import { createFileRoute } from "@tanstack/react-router";
import { CartContent } from "@/routes/cart";

export const Route = createFileRoute("/store/$vendorSlug/cart")({
  head: () => ({ meta: [{ title: "Store Cart" }] }),
  component: CartContent,
});
