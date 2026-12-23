import { createFileRoute } from "@tanstack/react-router";
import { SignupContent } from "@/routes/signup";

export const Route = createFileRoute("/store/$vendorSlug/signup")({
  head: () => ({ meta: [{ title: "Create account" }] }),
  component: SignupContent,
});
