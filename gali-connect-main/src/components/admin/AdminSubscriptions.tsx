import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Loader2,
  Users,
  Wallet,
  Activity,
  AlertTriangle,
  CalendarClock,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";

type StatusFilter = "all" | "active" | "expired";

function isSubscriptionExpired(expiresAt?: string | null): boolean {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).getTime();
  return Number.isFinite(ts) && ts <= Date.now();
}

function formatExpiryDelta(expiresAt?: string | null): string {
  if (!expiresAt) return "No expiry";
  const ts = new Date(expiresAt).getTime();
  if (!Number.isFinite(ts)) return "Invalid date";
  const diffDays = Math.ceil((ts - Date.now()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return `Expired ${Math.abs(diffDays)}d ago`;
  if (diffDays === 0) return "Expires today";
  return `${diffDays}d left`;
}

function toDateInputValue(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function addMonthsIso(months: number, baseIso?: string | null): string {
  const baseTs = baseIso ? new Date(baseIso).getTime() : NaN;
  const start = Number.isFinite(baseTs) && baseTs > Date.now() ? new Date(baseTs) : new Date();
  start.setMonth(start.getMonth() + months);
  return start.toISOString();
}

export function AdminSubscriptions() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [editingVendor, setEditingVendor] = useState<any | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [expiryDate, setExpiryDate] = useState<string>("");

  const { data: plansRes, isLoading: isLoadingPlans } = useQuery({
    queryKey: ["adminMembershipPlans"],
    queryFn: () => api.get<any>("/admin/membership-plans?include_inactive=true"),
  });

  const { data: vendorsRes, isLoading: isLoadingVendors } = useQuery({
    queryKey: ["adminVendorsList"],
    queryFn: () => api.get<any>("/admin/vendors?per_page=100"),
  });

  const plans: any[] = plansRes?.data?.data || plansRes?.data || [];
  const vendors: any[] = vendorsRes?.data?.data || vendorsRes?.data || [];

  const updateMembershipMutation = useMutation({
    mutationFn: async (payload: {
      vendorId: string;
      membership_plan_id?: string | null;
      membership_tier?: string | null;
      membership_expires_at?: string | null;
    }) => {
      const res = await api.patch(`/admin/vendors/${payload.vendorId}/membership`, {
        ...(payload.membership_plan_id !== undefined
          ? { membership_plan_id: payload.membership_plan_id }
          : {}),
        ...(payload.membership_tier !== undefined
          ? { membership_tier: payload.membership_tier }
          : {}),
        ...(payload.membership_expires_at !== undefined
          ? { membership_expires_at: payload.membership_expires_at }
          : {}),
      });
      if (!res.success) {
        throw new Error(res.error?.message || "Failed to update vendor membership");
      }
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminVendorsList"] });
      queryClient.invalidateQueries({ queryKey: ["adminMembershipPlans"] });
      queryClient.invalidateQueries({ queryKey: ["adminVendors"] });
      toast.success("Vendor membership updated successfully");
      setEditingVendor(null);
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to update vendor membership");
    },
  });

  const findPlanForVendor = (v: any) =>
    plans.find(
      (p: any) =>
        (v.membership_plan_id && p.id === v.membership_plan_id) ||
        p.slug === v.membership_tier,
    );

  const subscribedVendors = useMemo(
    () =>
      vendors.filter((v: any) => {
        const tier = String(v.membership_tier || "").toLowerCase();
        return tier && tier !== "basic" && tier !== "free" && !tier.startsWith("free-");
      }),
    [vendors],
  );

  const activeSubscribers = useMemo(
    () => subscribedVendors.filter((v: any) => !isSubscriptionExpired(v.membership_expires_at)),
    [subscribedVendors],
  );

  const expiredSubscribers = useMemo(
    () => subscribedVendors.filter((v: any) => isSubscriptionExpired(v.membership_expires_at)),
    [subscribedVendors],
  );

  const monthlyMrr = useMemo(
    () =>
      activeSubscribers.reduce((acc: number, v: any) => {
        const plan = findPlanForVendor(v);
        if (!plan) return acc;
        const price = Number(plan.price || 0);
        const period = String(plan.billing_period || "month").toLowerCase();
        if (period === "lifetime") return acc;
        if (period === "year" || period === "yearly") return acc + price / 12;
        if (period === "quarter" || period === "quarterly") return acc + price / 3;
        return acc + price;
      }, 0),
    [activeSubscribers, plans],
  );

  const visibleRows = useMemo(() => {
    const base =
      filter === "active"
        ? activeSubscribers
        : filter === "expired"
          ? expiredSubscribers
          : subscribedVendors;
    const q = search.trim().toLowerCase();
    const filtered = q
      ? base.filter(
          (v: any) =>
            String(v.business_name || "").toLowerCase().includes(q) ||
            String(v.membership_tier || "").toLowerCase().includes(q),
        )
      : base;
    return [...filtered].sort((a: any, b: any) => {
      const aExp = isSubscriptionExpired(a.membership_expires_at) ? 1 : 0;
      const bExp = isSubscriptionExpired(b.membership_expires_at) ? 1 : 0;
      if (aExp !== bExp) return bExp - aExp; // expired first for admin attention
      const aTs = a.membership_expires_at ? new Date(a.membership_expires_at).getTime() : Infinity;
      const bTs = b.membership_expires_at ? new Date(b.membership_expires_at).getTime() : Infinity;
      return aTs - bTs;
    });
  }, [filter, activeSubscribers, expiredSubscribers, subscribedVendors, search]);

  const openManageModal = (vendor: any) => {
    const matched = findPlanForVendor(vendor);
    setEditingVendor(vendor);
    setSelectedPlanId(matched?.id || vendor.membership_plan_id || "basic");
    setExpiryDate(toDateInputValue(vendor.membership_expires_at));
  };

  const handleSave = () => {
    if (!editingVendor) return;
    if (selectedPlanId === "basic") {
      updateMembershipMutation.mutate({
        vendorId: editingVendor.id,
        membership_plan_id: null,
        membership_tier: "basic",
        membership_expires_at: null,
      });
      return;
    }
    const chosenPlan = plans.find((p: any) => p.id === selectedPlanId);
    const isoExpiry = expiryDate
      ? new Date(`${expiryDate}T23:59:59.000Z`).toISOString()
      : null;
    updateMembershipMutation.mutate({
      vendorId: editingVendor.id,
      membership_plan_id: selectedPlanId || null,
      membership_tier: chosenPlan?.slug || editingVendor.membership_tier,
      membership_expires_at: isoExpiry,
    });
  };

  if (isLoadingPlans || isLoadingVendors) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h2 className="font-display text-3xl font-bold tracking-tight text-foreground">
          Subscriptions Overview
        </h2>
        <p className="text-muted-foreground text-sm mt-1">
          Monitor active and expired vendor subscriptions, renew or adjust expiry dates, and downgrade plans.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active Subscribers</CardTitle>
            <Users className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">{activeSubscribers.length}</div>
            <p className="text-xs text-muted-foreground">Non-expired paid plans</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Expired Plans</CardTitle>
            <AlertTriangle className="h-4 w-4 text-rose-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-600">{expiredSubscribers.length}</div>
            <p className="text-xs text-muted-foreground">Need renewal or downgrade</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Monthly MRR (Est)</CardTitle>
            <Wallet className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">₹{Math.round(monthlyMrr).toLocaleString("en-IN")}</div>
            <p className="text-xs text-muted-foreground">Active non-expired plans only</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active Plans</CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{plans.filter((p: any) => p.is_active).length}</div>
            <p className="text-xs text-muted-foreground">Available to vendors</p>
          </CardContent>
        </Card>
      </div>

      <div className="rounded-3xl border border-border bg-card shadow-sm overflow-hidden mt-8">
        <div className="p-6 border-b border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h3 className="font-display text-lg font-bold">Vendor Subscriptions</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vendor or plan..."
              className="h-9 w-52 rounded-xl text-xs"
            />
            {(
              [
                { id: "all", label: `All (${subscribedVendors.length})` },
                { id: "active", label: `Active (${activeSubscribers.length})` },
                { id: "expired", label: `Expired (${expiredSubscribers.length})` },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.id}
                size="sm"
                variant={filter === tab.id ? "default" : "outline"}
                onClick={() => setFilter(tab.id)}
                className="rounded-xl text-xs h-9"
              >
                {tab.label}
              </Button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-muted-foreground uppercase bg-muted/50 border-b border-border">
              <tr>
                <th className="px-6 py-4 font-bold">Vendor</th>
                <th className="px-6 py-4 font-bold">Plan</th>
                <th className="px-6 py-4 font-bold">Price</th>
                <th className="px-6 py-4 font-bold">Status</th>
                <th className="px-6 py-4 font-bold">Expiry</th>
                <th className="px-6 py-4 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-muted-foreground">
                    No subscriptions match this filter
                  </td>
                </tr>
              ) : (
                visibleRows.map((vendor: any) => {
                  const plan = findPlanForVendor(vendor) || {};
                  const expired = isSubscriptionExpired(vendor.membership_expires_at);
                  return (
                    <tr key={vendor.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                      <td className="px-6 py-4 font-bold">{vendor.business_name}</td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary/10 text-primary uppercase">
                          {vendor.membership_tier}
                        </span>
                      </td>
                      <td className="px-6 py-4 font-bold">
                        ₹{Number(plan.price || 0)}
                        {plan.billing_period && (
                          <span className="ml-1 text-[10px] font-normal text-muted-foreground uppercase">
                            / {plan.billing_period}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        {expired ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-rose-600 font-bold text-xs uppercase tracking-wider border border-rose-500/20">
                            Expired
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-emerald-600 font-bold text-xs uppercase tracking-wider border border-emerald-500/20">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-foreground font-medium">
                          {vendor.membership_expires_at
                            ? new Date(vendor.membership_expires_at).toLocaleDateString("en-IN")
                            : "Never"}
                        </div>
                        <div
                          className={`text-[11px] font-semibold ${
                            expired ? "text-rose-600" : "text-muted-foreground"
                          }`}
                        >
                          {formatExpiryDelta(vendor.membership_expires_at)}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openManageModal(vendor)}
                          className="rounded-xl text-xs gap-1.5"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                          Manage
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Manage Subscription Modal */}
      <Dialog open={Boolean(editingVendor)} onOpenChange={(open) => !open && setEditingVendor(null)}>
        <DialogContent className="sm:max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-display text-lg font-bold">
              <CalendarClock className="h-5 w-5 text-primary" />
              Manage Subscription
            </DialogTitle>
            <DialogDescription>
              {editingVendor?.business_name} — update plan, extend by 1 month, expire now, or downgrade to Basic.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Plan
              </label>
              <select
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="w-full h-10 rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="basic">Basic / Free (no expiry)</option>
                {plans.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — ₹{Number(p.price || 0)} / {p.billing_period}
                    {!p.is_active ? " (inactive)" : ""}
                  </option>
                ))}
              </select>
            </div>

            {selectedPlanId !== "basic" && (
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Expiry Date
                </label>
                <Input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="rounded-xl"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-xl text-xs"
                    onClick={() =>
                      setExpiryDate(addMonthsIso(1, editingVendor?.membership_expires_at).slice(0, 10))
                    }
                  >
                    +1 Month
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-xl text-xs"
                    onClick={() =>
                      setExpiryDate(addMonthsIso(3, editingVendor?.membership_expires_at).slice(0, 10))
                    }
                  >
                    +3 Months
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-xl text-xs"
                    onClick={() =>
                      setExpiryDate(addMonthsIso(12, editingVendor?.membership_expires_at).slice(0, 10))
                    }
                  >
                    +1 Year
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-xl text-xs text-rose-600 border-rose-500/30 hover:bg-rose-500/10"
                    onClick={() => {
                      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
                      setExpiryDate(yesterday.toISOString().slice(0, 10));
                    }}
                  >
                    Expire Now
                  </Button>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              onClick={() => setEditingVendor(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="rounded-xl font-bold"
              disabled={updateMembershipMutation.isPending}
              onClick={handleSave}
            >
              {updateMembershipMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving...
                </>
              ) : (
                "Save Changes"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
