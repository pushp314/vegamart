import { createFileRoute } from "@tanstack/react-router";
import { LoginContent } from "@/routes/login";

export const Route = createFileRoute("/store/$vendorSlug/login")({
  head: () => ({ meta: [{ title: "Sign in" }] }),
  component: LoginContent,
});
