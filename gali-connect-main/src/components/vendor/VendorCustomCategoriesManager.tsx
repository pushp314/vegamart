import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Edit2,
  FolderPlus,
  ImagePlus,
  Loader2,
  Plus,
  Shapes,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, formatErrorMessage } from "@/lib/api";
import { prepareImageForUpload } from "@/lib/image-upload";

export interface VendorCustomCategory {
  id: string;
  vendor_id: string;
  name: string;
  image_url: string | null;
  product_count: number;
  created_at: string;
  updated_at: string;
}

export function VendorCustomCategoriesManager() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<VendorCustomCategory | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VendorCustomCategory | null>(null);

  const [catName, setCatName] = useState("");
  const [catImageUrl, setCatImageUrl] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    data: categoriesRes,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["vendorCustomCategories"],
    queryFn: async () => {
      const res = await api.get<VendorCustomCategory[]>("/vendors/me/custom-categories");
      if (!res.success) {
        throw new Error(formatErrorMessage(res.error, "Failed to load categories"));
      }
      return res;
    },
  });

  const categories = categoriesRes?.data || [];

  const openCreate = () => {
    setEditingCategory(null);
    setCatName("");
    setCatImageUrl("");
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (cat: VendorCustomCategory) => {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatImageUrl(cat.image_url || "");
    setFormError(null);
    setFormOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setFormError(null);
    try {
      const preparedFile = await prepareImageForUpload(file);
      const formData = new FormData();
      formData.append("file", preparedFile);
      formData.append("folder", "categories");

      const res = await api.post<{ data?: { url?: string }; url?: string; fileUrl?: string }>(
        "/uploads",
        formData,
      );
      const uploadedUrl =
        res?.data?.data?.url || res?.data?.url || (res as unknown as { url?: string })?.url || res?.data?.fileUrl;

      if (!res?.success || !uploadedUrl) {
        throw new Error(formatErrorMessage(res?.error, "Failed to upload category image"));
      }

      setCatImageUrl(uploadedUrl);
      toast.success("Category image uploaded!");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to upload image";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmedName = catName.trim();
      if (!trimmedName) {
        throw new Error("Category name is required.");
      }

      const payload: { name: string; image_url?: string | null } = {
        name: trimmedName,
        image_url: catImageUrl.trim() || null,
      };

      const res = editingCategory
        ? await api.patch<VendorCustomCategory>(
            `/vendors/me/custom-categories/${editingCategory.id}`,
            payload,
          )
        : await api.post<VendorCustomCategory>("/vendors/me/custom-categories", payload);

      if (!res.success) {
        throw new Error(formatErrorMessage(res.error, "Failed to save custom category"));
      }
      return res.data;
    },
    onSuccess: () => {
      toast.success(
        editingCategory ? "Custom category updated!" : "Custom category created!",
      );
      setFormOpen(false);
      setFormError(null);
      queryClient.invalidateQueries({ queryKey: ["vendorCustomCategories"] });
      queryClient.invalidateQueries({ queryKey: ["vendorProducts"] });
      queryClient.invalidateQueries({ queryKey: ["vendorPublicCustomCategories"] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Could not save custom category";
      setFormError(msg);
      toast.error(msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (categoryId: string) => {
      const res = await api.delete(`/vendors/me/custom-categories/${categoryId}`);
      if (!res.success) {
        throw new Error(formatErrorMessage(res.error, "Failed to delete custom category"));
      }
    },
    onSuccess: () => {
      toast.success("Category removed. Associated products are now uncategorized.");
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ["vendorCustomCategories"] });
      queryClient.invalidateQueries({ queryKey: ["vendorProducts"] });
      queryClient.invalidateQueries({ queryKey: ["vendorPublicCustomCategories"] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Failed to delete category");
    },
  });

  return (
    <section className="rounded-3xl border border-border bg-card p-5 shadow-soft space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold flex items-center gap-2">
            <Shapes className="h-5 w-5 text-emerald-600" />
            Manage Storefront Categories
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Organize your shop catalog with custom categories shown directly on your storefront.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="rounded-2xl bg-emerald-500 text-black px-4 py-2.5 text-xs font-bold shadow-md hover:bg-emerald-400 inline-flex items-center justify-center gap-1.5 shrink-0"
        >
          <Plus className="h-3.5 w-3.5" /> New Category
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
          Loading your categories...
        </div>
      ) : isError ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6 text-center space-y-2">
          <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
            Could not load custom categories.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="rounded-xl bg-primary text-primary-foreground px-4 py-1.5 text-xs font-bold"
          >
            Try again
          </button>
        </div>
      ) : categories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-muted/20 p-10 text-center space-y-3">
          <FolderPlus className="h-9 w-9 mx-auto text-muted-foreground/60" />
          <div>
            <h4 className="font-bold text-sm text-foreground">No custom categories yet</h4>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
              Create categories like &ldquo;Combos&rdquo;, &ldquo;Morning Specials&rdquo;, or
              &ldquo;Festive Boxes&rdquo; to help customers browse your store faster.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-emerald-500 text-black px-4 py-2 text-xs font-bold shadow-sm hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" /> Create First Category
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="flex items-center gap-3.5 rounded-2xl border border-border bg-background/60 p-3.5 hover:border-emerald-500/30 transition-colors"
            >
              <div className="h-14 w-14 rounded-full overflow-hidden bg-muted border border-border shrink-0 grid place-items-center">
                {cat.image_url ? (
                  <img
                    src={cat.image_url}
                    alt={cat.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Shapes className="h-6 w-6 text-muted-foreground/60" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h4 className="font-bold text-sm text-foreground truncate">{cat.name}</h4>
                <p className="text-[11px] text-muted-foreground">
                  {cat.product_count} {cat.product_count === 1 ? "product" : "products"}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(cat)}
                  aria-label={`Edit ${cat.name}`}
                  className="p-2 rounded-xl border border-border bg-card hover:bg-muted text-foreground transition-colors"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(cat)}
                  aria-label={`Delete ${cat.name}`}
                  className="p-2 rounded-xl border border-border bg-card hover:bg-rose-500/10 text-rose-600 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Dialog open={formOpen} onOpenChange={(open) => !saveMutation.isPending && setFormOpen(open)}>
        <DialogContent className="rounded-3xl border-border max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display">
              {editingCategory ? "Edit Storefront Category" : "Create Storefront Category"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Storefront categories organize products inside your shop page without affecting main
              marketplace categories.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
            className="space-y-4 pt-1"
          >
            {formError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300"
              >
                {formError}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="customCategoryName"
                className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Category Name *
              </label>
              <input
                id="customCategoryName"
                type="text"
                value={catName}
                maxLength={120}
                required
                onChange={(e) => {
                  setCatName(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="e.g. Fresh Combos, Dairy & Curd"
                className="w-full rounded-2xl border border-border bg-muted/50 px-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                Category Image (Circular display)
              </label>
              <div className="flex items-center gap-4">
                <div className="relative h-16 w-16 rounded-full overflow-hidden border-2 border-border bg-muted shrink-0 grid place-items-center">
                  {catImageUrl ? (
                    <img
                      src={catImageUrl}
                      alt="Category preview"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <ImagePlus className="h-6 w-6 text-muted-foreground/60" />
                  )}
                  {catImageUrl && (
                    <button
                      type="button"
                      onClick={() => setCatImageUrl("")}
                      aria-label="Remove image"
                      className="absolute inset-0 bg-black/50 opacity-0 hover:opacity-100 text-white grid place-items-center transition-opacity"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg, image/png, image/webp, image/avif, image/gif"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="w-full rounded-2xl border border-border bg-card hover:bg-muted px-3.5 py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    {isUploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {isUploading ? "Uploading..." : "Upload Photo"}
                  </button>
                  <input
                    type="url"
                    value={catImageUrl}
                    onChange={(e) => setCatImageUrl(e.target.value)}
                    placeholder="Or paste image URL (https://...)"
                    className="w-full rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-[11px] focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                disabled={saveMutation.isPending}
                className="flex-1 rounded-2xl border border-border py-2.5 text-xs font-bold hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saveMutation.isPending || isUploading}
                className="flex-1 rounded-2xl bg-emerald-500 text-black py-2.5 text-xs font-bold shadow-md hover:bg-emerald-400 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {saveMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : editingCategory ? (
                  "Update Category"
                ) : (
                  "Create Category"
                )}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Safe Delete Confirmation Modal */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="rounded-3xl border-border max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2 text-rose-600">
              <AlertCircle className="h-5 w-5" /> Delete Category
            </DialogTitle>
            <DialogDescription className="text-xs">
              Delete <strong>{deleteTarget?.name}</strong>? Products assigned to this category will{" "}
              <strong>not</strong> be deleted—they will automatically revert to{" "}
              <strong>Uncategorized</strong> inside your store.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMutation.isPending}
              className="flex-1 rounded-2xl border border-border py-2.5 text-xs font-bold hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              className="flex-1 rounded-2xl bg-rose-600 text-white py-2.5 text-xs font-bold hover:bg-rose-700 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {deleteMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                "Delete Category"
              )}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
