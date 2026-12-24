import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Share2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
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
  type SocialLinkRecord,
  type SocialPlatform,
} from "@/lib/social-platforms";
import { SocialLinksBar } from "@/components/marketplace/SocialLinksBar";

export interface SocialLinkSavePayload {
  platform: SocialPlatform;
  icon: SocialIconOption;
  label: string | null;
  url: string;
  is_active: boolean;
}

export interface SocialLinksManagerProps {
  title: string;
  subtitle: string;
  previewTitle: string;
  emptyPreviewText: string;
  emptyListText: string;
  modalDescription: string;
  visibilityDescription: string;
  links: SocialLinkRecord[];
  isLoading: boolean;
  isSaving?: boolean;
  isReordering?: boolean;
  isToggling?: boolean;
  onSaveLink: (payload: SocialLinkSavePayload, editingId?: string) => Promise<void>;
  onToggleActive: (id: string, nextActive: boolean) => Promise<void>;
  onReorder: (linkIds: string[]) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function SocialLinksManager({
  title,
  subtitle,
  previewTitle,
  emptyPreviewText,
  emptyListText,
  modalDescription,
  visibilityDescription,
  links,
  isLoading,
  isSaving = false,
  isReordering = false,
  isToggling = false,
  onSaveLink,
  onToggleActive,
  onReorder,
  onDelete,
}: SocialLinksManagerProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<SocialLinkRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SocialLinkRecord | null>(null);

  const [platform, setPlatform] = useState<SocialPlatform>("instagram");
  const [icon, setIcon] = useState<SocialIconOption>("instagram");
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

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

  const openEditModal = (item: SocialLinkRecord) => {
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const safeHref = sanitizeSafeSocialHref(url, platform);
    if (!safeHref) {
      const msg =
        platform === "email"
          ? "Please enter a valid email address."
          : "Please enter a valid https:// or http:// link. Unsafe schemes like javascript: or data: are blocked.";
      setFormError(msg);
      toast.error(msg);
      return;
    }

    try {
      await onSaveLink(
        {
          platform,
          icon,
          label: label.trim() || null,
          url: safeHref,
          is_active: isActive,
        },
        editingLink?.id,
      );
      setModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save social link";
      setFormError(msg);
      toast.error(msg);
    }
  };

  const moveItem = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= links.length) return;
    const reordered = [...links];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved!);
    try {
      await onReorder(reordered.map((l) => l.id));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to reorder links");
    }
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
            {title}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>
        </div>
        <Button
          onClick={openAddModal}
          className="rounded-2xl font-bold gap-2 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" /> Add Social Link
        </Button>
      </div>

      {/* Live Preview */}
      <Card className="rounded-3xl border-border/70">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-bold flex items-center justify-between">
            <span>{previewTitle}</span>
            <span className="text-xs font-normal text-muted-foreground">
              {activeLinksPreview.length} visible{" "}
              {activeLinksPreview.length === 1 ? "link" : "links"}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {activeLinksPreview.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">{emptyPreviewText}</p>
          ) : (
            <SocialLinksBar links={activeLinksPreview} ariaLabel={previewTitle} />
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
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">{emptyListText}</p>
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
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-border/60 bg-muted/40">
                        <SocialPlatformIcon
                          platform={item.platform}
                          icon={item.icon}
                          className="h-6 w-6"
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
                          disabled={isToggling}
                          onCheckedChange={(checked) => {
                            onToggleActive(item.id, checked).catch((err: unknown) =>
                              toast.error(err instanceof Error ? err.message : "Update failed"),
                            );
                          }}
                        />
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl"
                        aria-label="Move link up"
                        disabled={idx === 0 || isReordering}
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
                        disabled={idx === links.length - 1 || isReordering}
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
            <DialogDescription className="text-xs">{modalDescription}</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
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
                      className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-2.5 text-[11px] font-bold transition-all ${
                        selected
                          ? "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/30"
                          : "border-border bg-card hover:bg-muted text-foreground"
                      }`}
                    >
                      <SocialPlatformIcon platform={p} className="h-5 w-5" />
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
                      <SocialPlatformIcon platform={platform} icon={opt.id} className="h-5 w-5" />
                      <span className="truncate max-w-full">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="social-label" className="text-xs font-bold">
                Tooltip / Label (Optional)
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
                  Icon &amp; Pill Preview
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {SOCIAL_ICON_LIST.find((opt) => opt.id === icon)?.label || icon} icon
                </span>
              </div>
              <div className="inline-flex items-center gap-3 rounded-full border border-emerald-500/20 bg-emerald-50/85 dark:bg-emerald-950/35 px-4 py-2">
                {previewSafeHref ? (
                  <a
                    href={previewSafeHref}
                    target={previewSafeHref.startsWith("mailto:") ? undefined : "_blank"}
                    rel={previewSafeHref.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                    aria-label="Selected icon preview"
                    title={label.trim() || selectedMeta.name}
                    className="inline-flex items-center gap-2 hover:scale-105 transition-transform"
                  >
                    <SocialPlatformIcon platform={platform} icon={icon} className="h-6 w-6" />
                    <span className="text-xs font-semibold text-foreground">
                      {label.trim() || selectedMeta.name}
                    </span>
                  </a>
                ) : (
                  <div className="inline-flex items-center gap-2" aria-label="Selected icon preview">
                    <SocialPlatformIcon platform={platform} icon={icon} className="h-6 w-6" />
                    <span className="text-xs font-semibold text-foreground">
                      {label.trim() || selectedMeta.name}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-border px-4 py-3">
              <div>
                <p className="text-xs font-bold">Visible to Customers</p>
                <p className="text-[11px] text-muted-foreground">{visibilityDescription}</p>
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
                disabled={isSaving}
                className="rounded-2xl text-xs font-bold gap-2"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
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
              </strong>
              ? Customers will no longer see it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-2xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!deleteTarget) return;
                onDelete(deleteTarget.id)
                  .then(() => setDeleteTarget(null))
                  .catch((err: unknown) =>
                    toast.error(err instanceof Error ? err.message : "Failed to delete link"),
                  );
              }}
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
