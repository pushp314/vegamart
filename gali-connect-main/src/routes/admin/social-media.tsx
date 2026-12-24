import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import {
  parsePlatformSocialLinks,
  type SocialLinkRecord,
} from "@/lib/social-platforms";
import {
  SocialLinksManager,
  type SocialLinkSavePayload,
} from "@/components/social/SocialLinksManager";

export const Route = createFileRoute("/admin/social-media")({
  component: AdminSocialMediaPage,
});

function AdminSocialMediaPage() {
  const queryClient = useQueryClient();

  const { data: settingsRes, isLoading } = useQuery({
    queryKey: ["adminSettings"],
    queryFn: () => api.get<Record<string, unknown> & { data?: Record<string, unknown> }>("/admin/settings"),
  });

  const links: SocialLinkRecord[] = useMemo(() => {
    const rawSettings = (settingsRes?.data?.data ?? settingsRes?.data ?? {}) as Record<
      string,
      unknown
    >;
    return parsePlatformSocialLinks(rawSettings["platform.social_links"]);
  }, [settingsRes?.data]);

  const persistLinksMutation = useMutation({
    mutationFn: async (nextLinks: SocialLinkRecord[]) => {
      const normalized = nextLinks.map((item, idx) => ({
        ...item,
        sort_order: idx,
      }));
      const res = await api.patch("/admin/settings", {
        "platform.social_links": JSON.stringify(normalized),
      });
      if (!res.success) {
        throw new Error(res.error?.message || "Failed to save VegaMart social links");
      }
      return normalized;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminSettings"] });
      queryClient.invalidateQueries({ queryKey: ["publicSettings"] });
    },
  });

  return (
    <SocialLinksManager
      title="VegaMart Social Links"
      subtitle="Manage VegaMart's official social media and contact links shown across the VegaMart homepage footer and Contact page."
      previewTitle="VegaMart Customer Preview"
      emptyPreviewText="No active VegaMart links yet. Enabled links appear cleanly in the VegaMart homepage footer and Contact Support page."
      emptyListText="Add VegaMart's official Instagram, Facebook, YouTube, WhatsApp, Telegram, X, or website links."
      modalDescription="Configure an official VegaMart social media, community, or website link."
      visibilityDescription="Show this link in VegaMart's public social links."
      links={links}
      isLoading={isLoading}
      isSaving={persistLinksMutation.isPending}
      isToggling={persistLinksMutation.isPending}
      isReordering={persistLinksMutation.isPending}
      onSaveLink={async (payload: SocialLinkSavePayload, editingId?: string) => {
        const nextLinks: SocialLinkRecord[] = editingId
          ? links.map((item) => (item.id === editingId ? { ...item, ...payload } : item))
          : [
              ...links,
              {
                id:
                  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                    ? crypto.randomUUID()
                    : `social-${Date.now()}`,
                ...payload,
                sort_order: links.length,
              },
            ];
        await persistLinksMutation.mutateAsync(nextLinks);
        toast.success(editingId ? "VegaMart social link updated" : "VegaMart social link added");
      }}
      onToggleActive={async (id, nextActive) => {
        const nextLinks = links.map((item) =>
          item.id === id ? { ...item, is_active: nextActive } : item,
        );
        await persistLinksMutation.mutateAsync(nextLinks);
        toast.success(nextActive ? "Social link is now visible" : "Social link hidden");
      }}
      onReorder={async (linkIds) => {
        const byId = new Map(links.map((l) => [l.id, l]));
        const nextLinks = linkIds
          .map((id) => byId.get(id))
          .filter((item): item is SocialLinkRecord => Boolean(item));
        await persistLinksMutation.mutateAsync(nextLinks);
        toast.success("Display order updated");
      }}
      onDelete={async (id) => {
        const nextLinks = links.filter((item) => item.id !== id);
        await persistLinksMutation.mutateAsync(nextLinks);
        toast.success("VegaMart social link deleted");
      }}
    />
  );
}
