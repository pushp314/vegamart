import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { VendorSocialLink } from "@/lib/social-platforms";
import {
  SocialLinksManager,
  type SocialLinkSavePayload,
} from "@/components/social/SocialLinksManager";

export const Route = createFileRoute("/vendor/social-media")({
  component: VendorSocialMediaPage,
});

function VendorSocialMediaPage() {
  const queryClient = useQueryClient();

  const { data: vendorRes } = useQuery({
    queryKey: ["vendorProfile"],
    queryFn: () =>
      api.get<{
        id?: string;
        business_name?: string;
        data?: { id: string; business_name?: string };
      }>("/vendors/me"),
  });
  const vendor =
    vendorRes?.data?.data ??
    (vendorRes?.data as { id?: string; business_name?: string } | undefined);

  const { data: linksRes, isLoading } = useQuery({
    queryKey: ["vendorSocialLinksMine"],
    queryFn: () => api.get<VendorSocialLink[]>("/vendors/me/social-links"),
  });

  const links: VendorSocialLink[] = useMemo(() => {
    const raw = linksRes?.data;
    return Array.isArray(raw) ? raw : [];
  }, [linksRes?.data]);

  const invalidateLinks = () => {
    queryClient.invalidateQueries({ queryKey: ["vendorSocialLinksMine"] });
    if (vendor?.id) {
      queryClient.invalidateQueries({ queryKey: ["vendorSocialLinks", vendor.id] });
    }
  };

  const saveMutation = useMutation({
    mutationFn: async ({
      payload,
      editingId,
    }: {
      payload: SocialLinkSavePayload;
      editingId?: string;
    }) => {
      const res = editingId
        ? await api.patch<VendorSocialLink>(`/vendors/me/social-links/${editingId}`, payload)
        : await api.post<VendorSocialLink>("/vendors/me/social-links", payload);
      if (!res.success) {
        throw new Error(res.error?.message || "Failed to save social link");
      }
      return res.data;
    },
    onSuccess: (_, vars) => {
      toast.success(vars.editingId ? "Social link updated" : "Social link added");
      invalidateLinks();
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, nextActive }: { id: string; nextActive: boolean }) => {
      const res = await api.patch(`/vendors/me/social-links/${id}`, { is_active: nextActive });
      if (!res.success) throw new Error(res.error?.message || "Failed to update visibility");
      return res.data;
    },
    onSuccess: (_, vars) => {
      toast.success(vars.nextActive ? "Social link is now visible" : "Social link hidden");
      invalidateLinks();
    },
  });

  const reorderMutation = useMutation({
    mutationFn: async (linkIds: string[]) => {
      const res = await api.patch("/vendors/me/social-links/reorder", { link_ids: linkIds });
      if (!res.success) throw new Error(res.error?.message || "Failed to reorder links");
      return res.data;
    },
    onSuccess: () => {
      toast.success("Display order updated");
      invalidateLinks();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/vendors/me/social-links/${id}`);
      if (!res.success) throw new Error(res.error?.message || "Failed to delete link");
    },
    onSuccess: () => {
      toast.success("Social link deleted");
      invalidateLinks();
    },
  });

  return (
    <SocialLinksManager
      title="Social Media Links"
      subtitle="Add unlimited social channels, map locations, menus, WhatsApp chat links, websites, or contact emails shown on your store page and Personal Store PWA."
      previewTitle="Customer Storefront Preview"
      emptyPreviewText="No active links yet. Enabled social links appear neatly under your store profile for customers."
      emptyListText="Connect your Instagram, WhatsApp, YouTube, website, or email so customers can reach your brand easily."
      modalDescription="Configure a verified social profile, map link, menu, or website for your storefront."
      visibilityDescription="Show this link on your vendor page and Personal Store PWA."
      links={links}
      isLoading={isLoading}
      isSaving={saveMutation.isPending}
      isToggling={toggleMutation.isPending}
      isReordering={reorderMutation.isPending}
      onSaveLink={async (payload, editingId) => {
        await saveMutation.mutateAsync({ payload, editingId });
      }}
      onToggleActive={async (id, nextActive) => {
        await toggleMutation.mutateAsync({ id, nextActive });
      }}
      onReorder={async (linkIds) => {
        await reorderMutation.mutateAsync(linkIds);
      }}
      onDelete={async (id) => {
        await deleteMutation.mutateAsync(id);
      }}
    />
  );
}
