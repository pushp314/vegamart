import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  ArrowUpRight,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Share2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  getSocialPlatformMeta,
  sanitizeSafeSocialHref,
  SOCIAL_ICON_LIST,
  SOCIAL_PLATFORM_LIST,
  SocialPlatformIcon,
  type SocialIconOption,
  type SocialPlatform,
  type VendorSocialLink,
} from "@/lib/social-platforms";

export const Route = createFileRoute("/vendor/social-media")({
  component: VendorSocialMediaPage,
});

function VendorSocialMediaPage() {
  const queryClient = useQueryClient();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<VendorSocialLink | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VendorSocialLink | null>(null);

  const [platform, setPlatform] = useState<SocialPlatform>("instagram");
  const [icon, setIcon] = useState<SocialIconOption>("instagram");
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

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
    mutationFn: async () => {
      const safeHref = sanitizeSafeSocialHref(url, platform);
      if (!safeHref) {
        throw new Error(
          platform === "email"
            ? "Please enter a valid email address."
            : "Please enter a valid https:// or http:// link. Unsafe schemes like javascript: or data: are blocked.",
        );
      }

      const payload = {
        platform,
        icon,
        label: label.trim() || null,
        url: safeHref,
        is_active: isActive,
      };

      const res = editingLink
        ? await api.patch<VendorSocialLink>(`/vendors/me/social-links/${editingLink.id}`, payload)
        : await api.post<VendorSocialLink>("/vendors/me/social-links", payload);

      if (!res.success) {
        throw new Error(res.error?.message || "Failed to save social link");
      }
      return res.data;
    },
    onSuccess: () => {
      toast.success(editingLink ? "Social link updated" : "Social link added");
      setModalOpen(false);
      invalidateLinks();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Failed to save social link";
      setFormError(msg);
      toast.error(msg);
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
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Failed to update visibility");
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
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Failed to reorder links");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/vendors/me/social-links/${id}`);
      if (!res.success) throw new Error(res.error?.message || "Failed to delete link");
    },
    onSuccess: () => {
      toast.success("Social link deleted");
      setDeleteTarget(null);
      invalidateLinks();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Failed to delete link");
    },
  });

  const openAddModal = () => {
    setEditingLink(null);
    setPlatform("instagram");
    setIcon("instagram");
    setLabel("");
    setUrl("");
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: VendorSocialLink) => {
    setEditingLink(item);
    const known = SOCIAL_PLATFORM_LIST.includes(item.platform as SocialPlatform)
      ? (item.platform as SocialPlatform)
      : "custom";
    setPlatform(known);
    const defaultIcon = getSocialPlatformMeta(known).defaultIcon;
    const matchedIcon = SOCIAL_ICON_LIST.find((opt) => opt.id === item.icon)?.id ?? defaultIcon;
    setIcon(matchedIcon);
    setLabel(item.label || "");
    setUrl(item.url);
    setIsActive(item.is_active);
    setFormError(null);
    setModalOpen(true);
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= links.length) return;
    const reordered = [...links];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved!);
    reorderMutation.mutate(reordered.map((l) => l.id));
  };

  const activeLinksPreview = links.filter(
    (l) => l.is_active && sanitizeSafeSocialHref(l.url, l.platform) !== null,
  );

  const selectedMeta = getSocialPlatformMeta(platform);
  const previewSafeHref = sanitizeSafeSocialHref(url, platform);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight flex items-center gap-2">
            <Share2 className="h-6 w-6 text-emerald-600" />
            Social Media Links
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Add unlimited social channels, map locations, menus, WhatsApp chat links, websites, or
            contact emails shown on your store page and Personal Store PWA.
          </p>
        </div>
        <Button
          onClick={openAddModal}
          className="rounded-2xl font-bold gap-2 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" /> Add Social Link
        </Button>
      </div>

      {/* Live Customer Preview */}
      <Card className="rounded-3xl border-border/70">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-bold flex items-center justify-between">
            <span>Customer Storefront Preview</span>
            <span className="text-xs font-normal text-muted-foreground">
              {activeLinksPreview.length} visible{" "}
              {activeLinksPreview.length === 1 ? "link" : "links"}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {activeLinksPreview.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              No active links yet. Enabled social links appear neatly under your store profile for
              customers.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {activeLinksPreview.map((item) => {
                const meta = getSocialPlatformMeta(item.platform);
                const href = sanitizeSafeSocialHref(item.url, item.platform)!;
                const displayLabel = item.label?.trim() || meta.name;
                return (
                  <a
                    key={item.id}
                    href={href}
                    target={href.startsWith("mailto:") ? undefined : "_blank"}
                    rel={href.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                    className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-transform hover:scale-[1.02] ${meta.badgeClass}`}
                  >
                    <SocialPlatformIcon
                      platform={item.platform}
                      icon={item.icon}
                      className="h-3.5 w-3.5"
                    />
                    <span>{displayLabel}</span>
                    <ExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Managed Links List */}
      <Card className="rounded-3xl border-border/70">
        <CardHeader>
          <CardTitle className="text-base font-bold">Configured Links ({links.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : links.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center space-y-3">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                <Share2 className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold">No social links added yet</p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Connect your Instagram, WhatsApp, YouTube, website, or email so customers can
                  reach your brand easily.
                </p>
              </div>
              <Button
                onClick={openAddModal}
                variant="outline"
                className="rounded-2xl text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" /> Add First Link
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {links.map((item, idx) => {
                const meta = getSocialPlatformMeta(item.platform);
                const safeHref = sanitizeSafeSocialHref(item.url, item.platform);
                return (
                  <div
                    key={item.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border p-4 transition-colors ${
                      item.is_active
                        ? "bg-card border-border"
                        : "bg-muted/30 border-border/50 opacity-75"
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                      <div
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl border ${meta.badgeClass}`}
                      >
                        <SocialPlatformIcon
                          platform={item.platform}
                          icon={item.icon}
                          className="h-5 w-5"
                        />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm truncate">
                            {item.label?.trim() || meta.name}
                          </span>
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            {meta.name}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              item.is_active
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400"
                            }`}
                          >
                            {item.is_active ? (
                              <>
                                <Eye className="h-3 w-3" /> Visible
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3 w-3" /> Hidden
                              </>
                            )}
                          </span>
                        </div>
                        {safeHref ? (
                          <a
                            href={safeHref}
                            target={safeHref.startsWith("mailto:") ? undefined : "_blank"}
                            rel={safeHref.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                            className="text-xs text-muted-foreground hover:text-primary hover:underline flex items-center gap-1 truncate max-w-md"
                          >
                            <span className="truncate">{item.url}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="text-xs text-muted-foreground truncate block">
                            {item.url}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 shrink-0">
                      <div className="flex items-center gap-1.5 mr-2">
                        <Switch
                          aria-label={`Toggle visibility for ${item.label || meta.name}`}
                          checked={item.is_active}
                          disabled={toggleMutation.isPending}
                          onCheckedChange={(checked) =>
                            toggleMutation.mutate({ id: item.id, nextActive: checked })
                          }
                        />
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl"
                        aria-label="Move link up"
                        disabled={idx === 0 || reorderMutation.isPending}
                        onClick={() => moveItem(idx, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl"
                        aria-label="Move link down"
                        disabled={idx === links.length - 1 || reorderMutation.isPending}
                        onClick={() => moveItem(idx, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl"
                        aria-label="Edit social link"
                        onClick={() => openEditModal(item)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl text-rose-600 hover:text-rose-700 hover:bg-rose-500/10"
                        aria-label="Delete social link"
                        onClick={() => setDeleteTarget(item)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add / Edit Dialog */}
      <Dialog open={modalOpen} onOpenChange={(next) => !next && setModalOpen(false)}>
        <DialogContent className="rounded-3xl max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold">
              {editingLink ? "Edit Social Link" : "Add Social Link"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure a verified social profile, map link, menu, or website for your storefront.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFormError(null);
              saveMutation.mutate();
            }}
            className="space-y-4 pt-2"
          >
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Platform
              </Label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {SOCIAL_PLATFORM_LIST.map((p) => {
                  const meta = getSocialPlatformMeta(p);
                  const selected = platform === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setPlatform(p);
                        setIcon(meta.defaultIcon);
                        setFormError(null);
                      }}
                      className={`flex flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-2.5 text-[11px] font-bold transition-all ${
                        selected
                          ? "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/30"
                          : "border-border bg-card hover:bg-muted text-foreground"
                      }`}
                    >
                      <SocialPlatformIcon
                        platform={p}
                        className={`h-4 w-4 ${meta.iconColorClass}`}
                      />
                      <span className="truncate max-w-full">{meta.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Choose Icon
              </Label>
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 max-h-44 overflow-y-auto p-1">
                {SOCIAL_ICON_LIST.map((opt) => {
                  const selected = icon === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setIcon(opt.id)}
                      className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-[10px] font-semibold transition-all ${
                        selected
                          ? "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/30"
                          : "border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <SocialPlatformIcon platform={platform} icon={opt.id} className="h-4 w-4" />
                      <span className="truncate max-w-full">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="social-label" className="text-xs font-bold">
                Display Label (Optional)
              </Label>
              <Input
                id="social-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={120}
                placeholder={`e.g. ${selectedMeta.name} or Order on ${selectedMeta.name}`}
                className="rounded-2xl text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="social-url" className="text-xs font-bold">
                {platform === "email" ? "Email Address *" : "Destination URL *"}
              </Label>
              <Input
                id="social-url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  if (formError) setFormError(null);
                }}
                maxLength={500}
                placeholder={selectedMeta.placeholder}
                required
                className="rounded-2xl text-xs"
              />
              <p className="text-[11px] text-muted-foreground">{selectedMeta.hint}</p>
            </div>

            <div className="rounded-2xl border border-border bg-muted/40 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Icon & Link Preview
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {SOCIAL_ICON_LIST.find((opt) => opt.id === icon)?.label || icon} icon
                </span>
              </div>
              <div className="flex items-center gap-3">
                {previewSafeHref ? (
                  <a
                    href={previewSafeHref}
                    target={previewSafeHref.startsWith("mailto:") ? undefined : "_blank"}
                    rel={previewSafeHref.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                    className="group flex flex-1 max-w-xs items-center gap-2.5 rounded-xl border border-border/80 bg-card px-2.5 py-2 shadow-2xs hover:border-emerald-500/50 transition-all min-w-0"
                  >
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${selectedMeta.badgeClass}`}
                      aria-label="Selected icon preview"
                    >
                      <SocialPlatformIcon platform={platform} icon={icon} className="h-4 w-4" />
                    </span>
                    <span className="flex-1 min-w-0 truncate text-xs font-semibold text-foreground">
                      {label.trim() || selectedMeta.name}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 group-hover:text-emerald-600 transition-colors" />
                  </a>
                ) : (
                  <div className="flex flex-1 max-w-xs items-center gap-2.5 rounded-xl border border-border/80 bg-card px-2.5 py-2 shadow-2xs min-w-0">
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${selectedMeta.badgeClass}`}
                      aria-label="Selected icon preview"
                    >
                      <SocialPlatformIcon platform={platform} icon={icon} className="h-4 w-4" />
                    </span>
                    <span className="flex-1 min-w-0 truncate text-xs font-semibold text-foreground">
                      {label.trim() || selectedMeta.name}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40" />
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-border px-4 py-3">
              <div>
                <p className="text-xs font-bold">Visible to Customers</p>
                <p className="text-[11px] text-muted-foreground">
                  Show this link on your vendor page and Personal Store PWA.
                </p>
              </div>
              <Switch checked={isActive} onCheckedChange={setIsActive} />
            </div>

            {formError && (
              <p className="text-xs font-semibold text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                {formError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                className="rounded-2xl text-xs font-bold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saveMutation.isPending}
                className="rounded-2xl text-xs font-bold gap-2"
              >
                {saveMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingLink ? "Save Changes" : "Add Link"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Social Link?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove{" "}
              <strong>
                {deleteTarget?.label?.trim() ||
                  (deleteTarget ? getSocialPlatformMeta(deleteTarget.platform).name : "this link")}
              </strong>{" "}
              from your store? Customers will no longer see it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-2xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              className="rounded-2xl bg-rose-600 hover:bg-rose-700 text-white"
            >
              Delete Link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
