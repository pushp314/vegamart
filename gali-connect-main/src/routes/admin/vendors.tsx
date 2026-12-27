import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AdminVendors } from "@/components/admin/AdminVendors";
import { api, formatErrorMessage } from "@/lib/api";
import type { PaginationMeta } from "@/components/admin/AdminPaginationBar";

export const Route = createFileRoute("/admin/vendors")({
  component: AdminVendorsPage,
});

function AdminVendorsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "shop" | "roaming">("all");

  const { data: vendorsRes, isError } = useQuery({
    queryKey: ["adminVendors", page, search, typeFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("per_page", "20");
      if (search.trim()) params.set("q", search.trim());
      if (typeFilter !== "all") params.set("roaming", typeFilter === "roaming" ? "true" : "false");
      return api.get<any>(`/admin/vendors?${params.toString()}`);
    },
    retry: false,
  });

  useEffect(() => {
    if (isError) {
      toast.error("Backend unavailable. Start the Go server on port 8080.");
    }
  }, [isError]);

  const vendorList: any[] = Array.isArray(vendorsRes?.data)
    ? vendorsRes.data
    : Array.isArray((vendorsRes?.data as any)?.data)
      ? (vendorsRes?.data as any).data
      : [];

  const pagination = vendorsRes?.pagination as PaginationMeta | undefined;

  const handleFilterChange = (nextSearch: string, nextType: string) => {
    setSearch(nextSearch);
    setTypeFilter(nextType as any);
    setPage(1);
  };

  const approveVendorMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post(`/admin/vendors/${id}/review`, { decision: "approve" });
      if (!res.success) throw new Error(formatErrorMessage(res.error, "Failed to approve vendor"));
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      toast.success("Vendor approved successfully!");
    },
    onError: () => toast.error("Failed to approve vendor"),
  });

  const rejectVendorMutation = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await api.post(`/admin/vendors/${id}/review`, { decision: "reject", reason });
      if (!res.success) throw new Error(formatErrorMessage(res.error, "Failed to reject vendor"));
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      toast.success("Vendor rejected");
    },
    onError: () => toast.error("Failed to reject vendor"),
  });

  const suspendVendorMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post(`/admin/vendors/${id}/suspend`, {});
      if (!res.success) throw new Error(formatErrorMessage(res.error, "Failed to suspend vendor"));
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      toast.success("Vendor suspended");
    },
    onError: () => toast.error("Failed to suspend vendor"),
  });

  const restoreVendorMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post(`/admin/vendors/${id}/restore`, {});
      if (!res.success) throw new Error(formatErrorMessage(res.error, "Failed to unsuspend vendor"));
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      toast.success("Vendor unsuspended");
    },
    onError: () => toast.error("Failed to unsuspend vendor"),
  });

  const deleteVendorMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/admin/vendors/${id}`);
      if (!res.success) throw new Error(formatErrorMessage(res.error, "Failed to delete vendor"));
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      toast.success("Vendor deleted successfully");
    },
    onError: () => toast.error("Failed to delete vendor"),
  });

  const promoteVendorMutation = useMutation({
    mutationFn: async ({
      id,
      sponsored_until,
      sponsored_priority,
    }: {
      id: string;
      sponsored_until?: string | null;
      sponsored_priority?: number;
    }) => {
      const res = await api.patch(`/admin/vendors/${id}/promote`, {
        is_sponsored: true,
        sponsored_until,
        sponsored_priority,
      });
      if (!res.success) throw new Error(formatErrorMessage(res.error, "Failed to promote vendor"));
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      toast.success("Vendor promoted to Top Search Placement");
    },
    onError: () => toast.error("Failed to promote vendor"),
  });

  const unpromoteVendorMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.patch(`/admin/vendors/${id}/promote`, { is_sponsored: false });
      if (!res.success) throw new Error(formatErrorMessage(res.error, "Failed to demote vendor"));
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      toast.success("Vendor demoted from Top Search Placement");
    },
    onError: () => toast.error("Failed to demote vendor"),
  });

  const togglePersonalStoreMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const res = await api.patch(`/admin/vendors/${id}/personal-store`, {
        personal_store_enabled: enabled,
      });
      if (!res.success) {
        throw new Error(formatErrorMessage(res.error, "Failed to update personal storefront status"));
      }
      return { id, enabled, data: res.data };
    },
    onSuccess: (_result, variables) => {
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      queryClient.invalidateQueries({ queryKey: ["vendor", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["vendors"] });
      toast.success(
        variables.enabled
          ? "Personal storefront enabled for vendor"
          : "Personal storefront disabled for vendor",
      );
    },
    onError: (err: unknown) => {
      toast.error(
        err instanceof Error ? err.message : "Failed to update personal storefront status",
      );
    },
  });

  return (
    <AdminVendors
      vendors={vendorList}
      pagination={pagination}
      onPageChange={setPage}
      search={search}
      typeFilter={typeFilter}
      onFilterChange={handleFilterChange}
      onApprove={(id) => approveVendorMutation.mutate(id)}
      onReject={(id, reason) => rejectVendorMutation.mutate({ id, reason })}
      onSuspend={(id) => suspendVendorMutation.mutate(id)}
      onRestore={(id) => restoreVendorMutation.mutate(id)}
      onDelete={(id) => deleteVendorMutation.mutate(id)}
      onPromote={(id, sponsored_until, sponsored_priority) =>
        promoteVendorMutation.mutate({ id, sponsored_until, sponsored_priority })
      }
      onUnpromote={(id) => unpromoteVendorMutation.mutate(id)}
      onTogglePersonalStore={(id, enabled) => togglePersonalStoreMutation.mutate({ id, enabled })}
      togglingPersonalStoreId={
        togglePersonalStoreMutation.isPending ? (togglePersonalStoreMutation.variables?.id ?? null) : null
      }
      isApproving={approveVendorMutation.isPending}
      isRejecting={rejectVendorMutation.isPending}
    />
  );
}
