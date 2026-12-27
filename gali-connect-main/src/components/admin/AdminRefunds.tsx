import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, formatErrorMessage } from "@/lib/api";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  Loader2,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Store,
  User,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { format } from "date-fns";
import { AdminPaginationBar, type PaginationMeta } from "./AdminPaginationBar";

interface DisputeItem {
  id: string;
  order_number: string;
  total: number | string;
  status: string;
  payment_status: string;
  payment_method: string;
  refund_reason: string | null;
  created_at: string;
  updated_at: string;
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
  } | null;
  vendor: {
    id: string;
    business_name: string;
    phone: string | null;
  } | null;
  items: Array<{
    id: string;
    product_name: string;
    quantity: number;
    unit_price: number | string;
    total_price: number | string;
    status: string;
  }>;
  payment: {
    id: string;
    amount: number | string;
    refund_amount: number | string | null;
    status: string;
    gateway_payment_id: string | null;
  } | null;
}

const REFUND_REASONS = [
  "Order Cancelled",
  "Item Missing",
  "Damaged / Quality Issue",
  "Wrong Item Delivered",
  "Delivery Delayed / Failed",
  "Pricing / Overcharge Error",
  "Other",
] as const;

interface RefundLookupResult {
  match_type: "order_id" | "order_number" | "invoice_number" | "master_order" | null;
  is_multi_sub_order: boolean;
  sibling_orders: Array<{
    id: string;
    order_number: string;
    invoice_number: string | null;
    total: number;
    status: string;
  }>;
  eligible: boolean;
  ineligibility_reason: string | null;
  order: {
    id: string;
    order_number: string;
    invoice_number: string | null;
    status: string;
    payment_status: string;
    payment_method: string;
    total: number;
    created_at: string;
    user: { id: string; name: string; email: string; phone: string | null } | null;
    vendor: { id: string; business_name: string; phone: string | null } | null;
  };
  payment: {
    id: string;
    status: string;
    method: string;
    amount: number;
    refund_amount: number;
    remaining_refundable: number;
    refund_status: string | null;
    refund_id: string | null;
    has_gateway_payment_id: boolean;
  } | null;
}

export function AdminRefunds() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<"ALL" | "PENDING" | "REFUNDED">("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedDispute, setSelectedDispute] = useState<DisputeItem | null>(null);
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [refundType, setRefundType] = useState<"FULL" | "PARTIAL">("FULL");
  const [customRefundAmount, setCustomRefundAmount] = useState("");
  const [refundReasonCategory, setRefundReasonCategory] = useState<string>("Order Cancelled");
  const [refundReason, setRefundReason] = useState("");

  // Verified Manual Refund workflow state
  const [manualQuery, setManualQuery] = useState("");
  const [manualLookupLoading, setManualLookupLoading] = useState(false);
  const [manualLookupError, setManualLookupError] = useState<string | null>(null);
  const [manualLookupResult, setManualLookupResult] = useState<RefundLookupResult | null>(null);
  const [manualAmount, setManualAmount] = useState("");
  const [manualReasonCategory, setManualReasonCategory] = useState<string>("Order Cancelled");
  const [manualReasonNote, setManualReasonNote] = useState("");
  const [manualIdempotencyKey, setManualIdempotencyKey] = useState<string>("");
  const [isManualConfirmOpen, setIsManualConfirmOpen] = useState(false);
  const [isManualProcessing, setIsManualProcessing] = useState(false);
  const lookupSeqRef = useRef(0);

  // Fetch disputes queue
  const { data: disputesRes, isLoading, refetch } = useQuery({
    queryKey: ["adminDisputes", page, filter],
    queryFn: () =>
      api.get<any>(
        `/admin/disputes?page=${page}&per_page=15${filter !== "ALL" ? `&status=${filter}` : ""}`
      ),
  });

  // Fetch pending / manual-review refund attempts (VEGAMART-023 reconciliation workflow)
  const { data: attemptsRes, refetch: refetchAttempts } = useQuery({
    queryKey: ["adminRefundAttempts"],
    queryFn: () => api.get<any[]>("/admin/refunds/attempts?status=active"),
  });
  const activeAttempts: any[] = Array.isArray(attemptsRes?.data) ? attemptsRes.data : [];

  const reconcileMutation = useMutation({
    mutationFn: async (attemptId: string) => {
      const res = await api.post<any>(`/admin/refunds/attempts/${encodeURIComponent(attemptId)}/reconcile`);
      if (!res.success) {
        throw new Error(formatErrorMessage(res.error, "Failed to reconcile refund attempt."));
      }
      return res.data;
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["adminRefundAttempts"] });
      queryClient.invalidateQueries({ queryKey: ["adminDisputes"] });
      if (data?.status === "PROCESSED") {
        toast.success(data?.message || "Refund confirmed as PROCESSED.");
      } else if (data?.status === "FAILED_DEFINITIVE") {
        toast.info(data?.message || "Refund failed at Razorpay; lock released.");
      } else {
        toast.info(data?.message || "Refund is still pending confirmation at Razorpay.");
      }
    },
    onError: (err: any) => {
      toast.error(err?.message || "Unable to reconcile refund attempt.");
    },
  });

  const disputes: DisputeItem[] = Array.isArray(disputesRes?.data?.data)
    ? disputesRes.data.data
    : Array.isArray(disputesRes?.data)
      ? disputesRes.data
      : [];

  const pagination = disputesRes?.data?.pagination as PaginationMeta | undefined;
  const stats = disputesRes?.data?.stats;

  // Process refund mutation
  const [disputeIdempotencyKey, setDisputeIdempotencyKey] = useState("");
  const refundMutation = useMutation({
    mutationFn: async ({
      orderId,
      amount,
      reason,
      idempotencyKey,
    }: {
      orderId: string;
      amount: number;
      reason: string;
      idempotencyKey: string;
    }) => {
      const res = await api.post<any>(`/payments/${encodeURIComponent(orderId)}/refund`, {
        amount,
        confirm_amount: amount,
        reason,
        idempotency_key: idempotencyKey,
      });
      if (!res.success) {
        throw new Error(formatErrorMessage(res.error, "Failed to process refund"));
      }
      return res.data;
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["adminDisputes"] });
      queryClient.invalidateQueries({ queryKey: ["adminRefundAttempts"] });
      if (data?.pending_confirmation || String(data?.status || "").toLowerCase() === "pending") {
        toast.info("Refund submitted and is pending Razorpay confirmation.");
      } else {
        toast.success("Refund processed successfully via Razorpay gateway!");
      }
      setIsRefundModalOpen(false);
      setSelectedDispute(null);
      setCustomRefundAmount("");
      setRefundReason("");
      setDisputeIdempotencyKey("");
    },
    onError: (err: any) => {
      queryClient.invalidateQueries({ queryKey: ["adminRefundAttempts"] });
      toast.error(err?.message || "Failed to process refund");
    },
  });

  const handleOpenRefundModal = (dispute: DisputeItem, type: "FULL" | "PARTIAL") => {
    setSelectedDispute(dispute);
    setRefundType(type);
    const paidAmt = Number(dispute.payment?.amount || dispute.total || 0);
    const alreadyRefunded = Number(dispute.payment?.refund_amount || 0);
    const maxRefund = Math.max(0, Math.round((paidAmt - alreadyRefunded) * 100) / 100);

    setCustomRefundAmount(type === "FULL" ? maxRefund.toFixed(2) : "");
    setRefundReasonCategory("Order Cancelled");
    setRefundReason(dispute.refund_reason || "");
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `adm_dsp_${crypto.randomUUID()}`
        : `adm_dsp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    setDisputeIdempotencyKey(generated);
    setIsRefundModalOpen(true);
  };

  const runManualLookup = async (rawQuery?: string) => {
    const q = (rawQuery ?? manualQuery).trim();
    if (!q) {
      setManualLookupError("Enter an Order UUID, Order # (VM-...), or Invoice # (INV-...).");
      return;
    }
    const seq = ++lookupSeqRef.current;
    setManualLookupLoading(true);
    setManualLookupError(null);
    setManualLookupResult(null);
    setManualAmount("");
    setManualIdempotencyKey("");
    setIsManualConfirmOpen(false);
    try {
      const res = await api.get<RefundLookupResult>(
        `/admin/refunds/lookup?q=${encodeURIComponent(q)}`,
      );
      if (seq !== lookupSeqRef.current) return;
      if (!res.success || !res.data) {
        setManualLookupError(formatErrorMessage(res.error, "Order not found."));
        return;
      }
      setManualLookupResult(res.data);
      const rem = res.data.payment?.remaining_refundable ?? 0;
      setManualAmount(res.data.eligible && rem > 0 ? rem.toFixed(2) : "");
    } catch (err: any) {
      if (seq !== lookupSeqRef.current) return;
      setManualLookupError(err?.message || "Failed to look up order.");
    } finally {
      if (seq === lookupSeqRef.current) {
        setManualLookupLoading(false);
      }
    }
  };

  const resolvedManualReason = [manualReasonCategory, manualReasonNote.trim()]
    .filter(Boolean)
    .join(" — ");

  const manualAmountNum = Number(manualAmount);
  const manualMaxRemaining = manualLookupResult?.payment?.remaining_refundable ?? 0;
  const manualAmountValid =
    Boolean(manualLookupResult?.eligible) &&
    Number.isFinite(manualAmountNum) &&
    manualAmountNum >= 0.01 &&
    Math.round(manualAmountNum * 100) <= Math.round(manualMaxRemaining * 100);

  const handleOpenManualConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualLookupResult?.eligible) {
      toast.error(manualLookupResult?.ineligibility_reason || "Please verify an eligible order first.");
      return;
    }
    if (!manualAmountValid) {
      toast.error(`Enter a valid amount between ₹0.01 and ₹${manualMaxRemaining.toFixed(2)}.`);
      return;
    }
    if (resolvedManualReason.length < 3) {
      toast.error("Please select or enter a valid refund reason.");
      return;
    }
    if (!manualIdempotencyKey) {
      const generated =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `adm_rf_${crypto.randomUUID()}`
          : `adm_rf_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
      setManualIdempotencyKey(generated);
    }
    setIsManualConfirmOpen(true);
  };

  const executeManualRefund = async () => {
    if (!manualLookupResult?.eligible || !manualAmountValid || isManualProcessing) return;
    const roundedAmount = Math.round(manualAmountNum * 100) / 100;
    const idemKey =
      manualIdempotencyKey ||
      (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `adm_rf_${crypto.randomUUID()}`
        : `adm_rf_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`);
    try {
      setIsManualProcessing(true);
      const res = await api.post<any>(
        `/payments/${encodeURIComponent(manualLookupResult.order.id)}/refund`,
        {
          amount: roundedAmount,
          confirm_amount: roundedAmount,
          reason: resolvedManualReason,
          idempotency_key: idemKey,
        },
      );

      if (res.success) {
        if (res.data?.pending_confirmation || res.data?.status === "pending") {
          toast.info(
            `Refund of ₹${roundedAmount.toFixed(2)} submitted for #${manualLookupResult.order.order_number} and awaiting gateway confirmation.`,
          );
        } else {
          toast.success(
            `Refund of ₹${roundedAmount.toFixed(2)} processed for #${manualLookupResult.order.order_number}!`,
          );
        }
        setIsManualConfirmOpen(false);
        setManualLookupResult(null);
        setManualQuery("");
        setManualAmount("");
        setManualReasonNote("");
        setManualIdempotencyKey("");
        queryClient.invalidateQueries({ queryKey: ["adminDisputes"] });
      } else {
        const codeTag = res.error?.code ? ` (${res.error.code})` : "";
        toast.error(`${formatErrorMessage(res.error, "Failed to process refund")}${codeTag}`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Error processing refund");
    } finally {
      setIsManualProcessing(false);
    }
  };

  const filteredDisputes = disputes.filter((d) => {
    const term = searchTerm.toLowerCase();
    return (
      d.order_number?.toLowerCase().includes(term) ||
      d.user?.name?.toLowerCase().includes(term) ||
      d.user?.phone?.includes(term) ||
      d.vendor?.business_name?.toLowerCase().includes(term) ||
      d.refund_reason?.toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-black tracking-tight text-foreground flex items-center gap-3">
            <span className="p-2.5 rounded-2xl bg-rose-500/10 text-rose-600 border border-rose-500/20">
              <RotateCcw className="h-7 w-7" />
            </span>
            Disputes & 1-Click Refund Manager
          </h2>
          <p className="text-muted-foreground text-sm mt-1">
            Resolve customer complaints, damaged goods, or order cancellations with 1-click Razorpay gateway refunds.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            refetch();
            toast.info("Refreshed disputes queue");
          }}
          className="rounded-xl"
        >
          <RefreshCw className="h-4 w-4 mr-2" /> Refresh
        </Button>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="rounded-3xl border border-border bg-card p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Pending Dispute Reviews
            </span>
            <div className="h-10 w-10 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
              <Clock className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-black text-amber-600">
            {stats?.pending_count ?? 0}
          </div>
          <p className="text-xs text-muted-foreground mt-1">Awaiting admin review or refund action</p>
        </div>

        <div className="rounded-3xl border border-border bg-card p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total Refunded (All-Time)
            </span>
            <div className="h-10 w-10 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
              <Banknote className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-black text-foreground">
            ₹{(stats?.total_refunded_amount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </div>
          <p className="text-xs text-muted-foreground mt-1">Processed back to customer accounts</p>
        </div>

        <div className="rounded-3xl border border-border bg-card p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total Cases Tracked
            </span>
            <div className="h-10 w-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <ShieldAlert className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-black text-foreground">
            {stats?.total_cases ?? 0}
          </div>
          <p className="text-xs text-muted-foreground mt-1">Total disputes and cancellations</p>
        </div>
      </div>

      {/* Disputes Table Section */}
      <div className="rounded-3xl border border-border bg-card p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search order #, customer, or vendor..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10 rounded-xl"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              variant={filter === "ALL" ? "default" : "outline"}
              size="sm"
              onClick={() => setFilter("ALL")}
              className="rounded-xl text-xs"
            >
              All Cases
            </Button>
            <Button
              variant={filter === "PENDING" ? "default" : "outline"}
              size="sm"
              onClick={() => setFilter("PENDING")}
              className="rounded-xl text-xs text-amber-600"
            >
              Pending ({stats?.pending_count ?? 0})
            </Button>
            <Button
              variant={filter === "REFUNDED" ? "default" : "outline"}
              size="sm"
              onClick={() => setFilter("REFUNDED")}
              className="rounded-xl text-xs text-emerald-600"
            >
              Refunded
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center p-16">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : filteredDisputes.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground border-2 border-dashed border-border rounded-2xl">
            <CheckCircle2 className="h-10 w-10 mx-auto text-emerald-500 mb-2 opacity-80" />
            <div className="font-bold text-foreground">No Disputes or Pending Refunds</div>
            <p className="text-xs mt-1">All customer orders and claims are in good standing.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredDisputes.map((dispute) => {
              const paidAmt = Number(dispute.payment?.amount || dispute.total || 0);
              const refundedAmt = Number(dispute.payment?.refund_amount || 0);
              const isFullyRefunded = dispute.payment_status === "REFUNDED" || (paidAmt > 0 && refundedAmt >= paidAmt);
              const isEligibleForRefund =
                dispute.payment_method !== "COD" &&
                !isFullyRefunded &&
                dispute.payment_status !== "FAILED";

              return (
                <div
                  key={dispute.id}
                  className="p-5 rounded-2xl border border-border bg-muted/20 hover:bg-muted/30 transition-all space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-base text-foreground">
                        Order #{dispute.order_number}
                      </span>
                      <Badge
                        className={`text-[10px] font-bold uppercase ${
                          isFullyRefunded
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
                            : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20"
                        }`}
                      >
                        {isFullyRefunded ? "✓ Refunded" : "⏳ Dispute / Review"}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] font-bold">
                        {dispute.payment_method}
                      </Badge>
                    </div>

                    <div className="text-xs text-muted-foreground">
                      Updated: {format(new Date(dispute.updated_at), "MMM d, yyyy • h:mm a")}
                    </div>
                  </div>

                  {/* Customer, Vendor, and Reason Breakdown */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-border/60 text-sm">
                    <div>
                      <div className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1 mb-1">
                        <User className="h-3.5 w-3.5" /> Customer Details
                      </div>
                      <div className="font-semibold text-foreground">{dispute.user?.name || "Guest"}</div>
                      <div className="text-xs text-muted-foreground">{dispute.user?.phone || dispute.user?.email}</div>
                    </div>

                    <div>
                      <div className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1 mb-1">
                        <Store className="h-3.5 w-3.5" /> Vendor Store
                      </div>
                      <div className="font-semibold text-foreground">{dispute.vendor?.business_name || "Vendor"}</div>
                      <div className="text-xs text-muted-foreground">{dispute.vendor?.phone}</div>
                    </div>

                    <div>
                      <div className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1 mb-1">
                        <AlertCircle className="h-3.5 w-3.5 text-rose-500" /> Dispute Reason / Note
                      </div>
                      <div className="text-xs text-rose-700 dark:text-rose-300 font-medium">
                        {dispute.refund_reason || "Customer requested refund / order cancelled."}
                      </div>
                    </div>
                  </div>

                  {/* Financial Details and Action Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-border">
                    <div className="flex items-center gap-4">
                      <div>
                        <span className="text-xs text-muted-foreground">Paid Amount: </span>
                        <span className="font-bold text-foreground">₹{paidAmt.toFixed(2)}</span>
                      </div>
                      {refundedAmt > 0 && (
                        <div>
                          <span className="text-xs text-muted-foreground">Refunded: </span>
                          <span className="font-bold text-emerald-600">₹{refundedAmt.toFixed(2)}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {isEligibleForRefund ? (
                        <>
                          <Button
                            size="sm"
                            onClick={() => handleOpenRefundModal(dispute, "FULL")}
                            className="rounded-xl font-bold bg-rose-600 hover:bg-rose-700 text-white text-xs shadow-sm"
                          >
                            <Zap className="h-3.5 w-3.5 mr-1" /> 1-Click Full Refund (₹{(paidAmt - refundedAmt).toFixed(2)})
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenRefundModal(dispute, "PARTIAL")}
                            className="rounded-xl text-xs border-rose-200 text-rose-700 hover:bg-rose-50"
                          >
                            Partial Refund
                          </Button>
                        </>
                      ) : isFullyRefunded ? (
                        <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
                          <CheckCircle2 className="h-4 w-4" /> Full payment refunded
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground italic">
                          COD Order / Gateway refund not required
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {pagination && (
          <div className="mt-6">
            <AdminPaginationBar pagination={pagination} onPageChange={setPage} />
          </div>
        )}
      </div>

      {/* Active Pending / Manual Review Refund Reconciliation Queue (VEGAMART-023) */}
      {activeAttempts.length > 0 && (
        <div className="rounded-3xl border border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <ShieldAlert className="h-5 w-5 text-amber-600 shrink-0" />
              <div>
                <h3 className="font-bold text-sm text-foreground">
                  Pending &amp; Manual Review Refunds ({activeAttempts.length})
                </h3>
                <p className="text-xs text-muted-foreground">
                  Check live Razorpay status instead of retrying blindly. Uncertain refunds remain locked until reconciled.
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => refetchAttempts()} className="rounded-xl text-xs">
              <RefreshCw className="h-3.5 w-3.5 mr-1" /> Refresh
            </Button>
          </div>
          <div className="space-y-2.5">
            {activeAttempts.map((att) => {
              const isUnknown = att.status === "UNKNOWN_REVIEW";
              const isPending = att.status === "GATEWAY_PENDING";
              const label = isUnknown
                ? "Manual Review Required"
                : isPending
                  ? "Pending at Gateway"
                  : "Reserved / In Flight";
              return (
                <div
                  key={att.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-foreground">
                        #{att.order?.order_number || att.order_id.slice(0, 8)}
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          isUnknown
                            ? "bg-rose-500/10 text-rose-700 border-rose-300"
                            : "bg-amber-500/10 text-amber-700 border-amber-300"
                        }
                      >
                        {label}
                      </Badge>
                      <span className="font-bold text-foreground">₹{Number(att.amount || 0).toFixed(2)}</span>
                    </div>
                    {att.razorpay_refund_id && (
                      <div className="text-muted-foreground">Razorpay Refund ID: {att.razorpay_refund_id}</div>
                    )}
                    {att.error_message && (
                      <div className="text-rose-600 dark:text-rose-400">{att.error_message}</div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reconcileMutation.isPending}
                    onClick={() => reconcileMutation.mutate(att.id)}
                    className="rounded-xl text-xs font-semibold shrink-0"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${reconcileMutation.isPending ? "animate-spin" : ""}`} />
                    Check Status with Razorpay
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Verified Manual Order Refund Card */}
      <div className="rounded-3xl border border-border bg-card p-6 shadow-sm max-w-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
            <Receipt className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-foreground">Manual Order Refund Tool</h3>
            <p className="text-xs text-muted-foreground">
              Verify an order by UUID, Order # (VM-...), or Invoice # (INV-...) before issuing a guarded gateway refund.
            </p>
          </div>
        </div>

        {/* Step 1: Lookup & Verify */}
        <div className="space-y-2">
          <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
            Step 1 — Order UUID, Order #, or Invoice #
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              placeholder="e.g. INV-E8B8021U3B, VM-..., or Order UUID"
              value={manualQuery}
              onChange={(e) => {
                // R-02: Invalidate any prior verified snapshot & ignore in-flight lookups
                lookupSeqRef.current += 1;
                setManualQuery(e.target.value);
                setManualLookupLoading(false);
                setManualLookupError(null);
                setManualLookupResult(null);
                setManualAmount("");
                setManualIdempotencyKey("");
                setIsManualConfirmOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  runManualLookup();
                }
              }}
              className="rounded-xl flex-1"
            />
            <Button
              type="button"
              variant="outline"
              disabled={manualLookupLoading || !manualQuery.trim()}
              onClick={() => runManualLookup()}
              className="rounded-xl font-bold shrink-0"
            >
              {manualLookupLoading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Checking...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4 mr-1.5" /> Look Up Order
                </>
              )}
            </Button>
          </div>

          {manualLookupError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{manualLookupError}</span>
            </div>
          )}
        </div>

        {/* Verified Order Snapshot */}
        {manualLookupResult && (
          <div className="space-y-4">
            <div
              className={`rounded-2xl border p-4 space-y-3 text-xs ${
                manualLookupResult.eligible
                  ? "border-emerald-500/30 bg-emerald-500/5"
                  : "border-amber-500/30 bg-amber-500/5"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm text-foreground flex items-center gap-2">
                  <span>Order #{manualLookupResult.order.order_number}</span>
                  {manualLookupResult.order.invoice_number && (
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {manualLookupResult.order.invoice_number}
                    </Badge>
                  )}
                </div>
                <Badge
                  className={
                    manualLookupResult.eligible
                      ? "bg-emerald-600 text-white"
                      : "bg-amber-600 text-white"
                  }
                >
                  {manualLookupResult.eligible ? "Eligible for Refund" : "Not Eligible"}
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-muted-foreground">
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider">Customer</span>
                  <span className="font-semibold text-foreground">
                    {manualLookupResult.order.user?.name || "—"}
                  </span>{" "}
                  <span>({manualLookupResult.order.user?.phone || manualLookupResult.order.user?.email || "—"})</span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider">Store</span>
                  <span className="font-semibold text-foreground">
                    {manualLookupResult.order.vendor?.business_name || "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider">Payment Method / Status</span>
                  <span className="font-semibold text-foreground">
                    {manualLookupResult.payment?.method || manualLookupResult.order.payment_method} •{" "}
                    {manualLookupResult.payment?.status || manualLookupResult.order.payment_status}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider">Order Status</span>
                  <span className="font-semibold text-foreground">{manualLookupResult.order.status}</span>
                </div>
              </div>

              {manualLookupResult.payment && (
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/60">
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-muted-foreground">Paid</span>
                    <span className="font-black text-sm text-foreground">
                      ₹{manualLookupResult.payment.amount.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-muted-foreground">Refunded</span>
                    <span className="font-black text-sm text-rose-600">
                      ₹{manualLookupResult.payment.refund_amount.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-muted-foreground">Remaining</span>
                    <span className="font-black text-sm text-emerald-600">
                      ₹{manualLookupResult.payment.remaining_refundable.toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

              {!manualLookupResult.eligible && manualLookupResult.ineligibility_reason && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 px-3 py-2 text-amber-900 dark:text-amber-200 font-semibold flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{manualLookupResult.ineligibility_reason}</span>
                </div>
              )}

              {manualLookupResult.is_multi_sub_order && manualLookupResult.sibling_orders.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {manualLookupResult.sibling_orders.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setManualQuery(sub.order_number);
                        runManualLookup(sub.order_number);
                      }}
                      className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold hover:border-primary"
                    >
                      Select #{sub.order_number} (₹{sub.total.toFixed(2)})
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Step 2: Refund Details */}
            {manualLookupResult.eligible && (
              <form onSubmit={handleOpenManualConfirm} className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Refund Amount (₹)
                      </label>
                      <button
                        type="button"
                        onClick={() => setManualAmount(manualMaxRemaining.toFixed(2))}
                        className="text-[11px] font-bold text-emerald-600 hover:underline"
                      >
                        Use Max (₹{manualMaxRemaining.toFixed(2)})
                      </button>
                    </div>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={manualMaxRemaining}
                      placeholder="0.00"
                      value={manualAmount}
                      onChange={(e) => setManualAmount(e.target.value)}
                      required
                      className="rounded-xl font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Refund Reason *
                    </label>
                    <select
                      value={manualReasonCategory}
                      onChange={(e) => setManualReasonCategory(e.target.value)}
                      className="w-full h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
                    >
                      {REFUND_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                    Audit Note (Optional)
                  </label>
                  <Input
                    placeholder="Additional details for audit log (e.g. customer confirmed via call)"
                    value={manualReasonNote}
                    onChange={(e) => setManualReasonNote(e.target.value)}
                    maxLength={180}
                    className="rounded-xl"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={!manualAmountValid || isManualProcessing}
                  className="w-full rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm"
                >
                  Review &amp; Confirm Refund
                  {manualAmountValid ? ` (₹${manualAmountNum.toFixed(2)})` : ""}
                </Button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Step 3: Manual Refund Confirmation Dialog */}
      <Dialog open={isManualConfirmOpen} onOpenChange={setIsManualConfirmOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-display text-xl font-bold text-rose-600">
              <ShieldAlert className="h-6 w-6" /> Confirm Manual Refund
            </DialogTitle>
            <DialogDescription>
              Gateway refunds are permanent and logged in the audit trail. Verify all details before confirming.
            </DialogDescription>
          </DialogHeader>
          {manualLookupResult && (
            <div className="space-y-3 text-sm py-2">
              <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Order #:</span>
                  <span className="font-mono font-bold">#{manualLookupResult.order.order_number}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Customer:</span>
                  <span className="font-bold">{manualLookupResult.order.user?.name || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Refund Amount:</span>
                  <span className="font-black text-rose-600">₹{manualAmountNum.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Remaining After Refund:</span>
                  <span className="font-bold text-foreground">
                    ₹{Math.max(0, manualMaxRemaining - manualAmountNum).toFixed(2)}
                  </span>
                </div>
                <div className="pt-2 border-t border-border/60 text-xs">
                  <span className="text-muted-foreground font-semibold block">Audit Reason:</span>
                  <span className="font-bold text-foreground">{resolvedManualReason}</span>
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={isManualProcessing}
              onClick={() => setIsManualConfirmOpen(false)}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isManualProcessing || !manualAmountValid}
              onClick={executeManualRefund}
              className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              {isManualProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Processing...
                </>
              ) : (
                `Issue Refund (₹${manualAmountNum.toFixed(2)})`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 1-Click / Partial Refund Modal */}
      <Dialog open={isRefundModalOpen} onOpenChange={setIsRefundModalOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-display text-xl font-bold text-rose-600">
              <RotateCcw className="h-6 w-6" />
              {refundType === "FULL" ? "1-Click Full Refund" : "Issue Partial Refund"}
            </DialogTitle>
            <DialogDescription>
              Execute instant Razorpay gateway refund for Order #{selectedDispute?.order_number}.
            </DialogDescription>
          </DialogHeader>

          {selectedDispute && (
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-2xl bg-muted/50 border border-border space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Customer:</span>
                  <span className="font-bold text-foreground">{selectedDispute.user?.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Vendor:</span>
                  <span className="font-semibold text-foreground">{selectedDispute.vendor?.business_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Original Paid:</span>
                  <span className="font-bold text-foreground">
                    ₹{Number(selectedDispute.payment?.amount || selectedDispute.total).toFixed(2)}
                  </span>
                </div>
                {Number(selectedDispute.payment?.refund_amount || 0) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Previously Refunded:</span>
                    <span className="font-bold text-emerald-600">
                      ₹{Number(selectedDispute.payment?.refund_amount).toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Refund Amount (₹)
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={customRefundAmount}
                  onChange={(e) => setCustomRefundAmount(e.target.value)}
                  required
                  className="rounded-xl font-bold text-base"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Refund Reason Category *
                </label>
                <select
                  value={refundReasonCategory}
                  onChange={(e) => setRefundReasonCategory(e.target.value)}
                  className="w-full h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
                >
                  {REFUND_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Refund Note (Optional)
                </label>
                <Input
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g. Customer return approved"
                  className="rounded-xl text-sm"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsRefundModalOpen(false)}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (!selectedDispute) return;
                const amt = parseFloat(customRefundAmount);
                const paid = Number(selectedDispute.payment?.amount || selectedDispute.total || 0);
                const prevRef = Number(selectedDispute.payment?.refund_amount || 0);
                const rem = Math.max(0, Math.round((paid - prevRef) * 100) / 100);
                if (!Number.isFinite(amt) || amt <= 0 || Math.round(amt * 100) > Math.round(rem * 100)) {
                  toast.error(`Enter a valid refund amount between ₹0.01 and ₹${rem.toFixed(2)}.`);
                  return;
                }
                const combinedReason = [refundReasonCategory, refundReason.trim()]
                  .filter(Boolean)
                  .join(" — ");
                refundMutation.mutate({
                  orderId: selectedDispute.id,
                  amount: Math.round(amt * 100) / 100,
                  reason: combinedReason,
                  idempotencyKey:
                    disputeIdempotencyKey ||
                    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                      ? `adm_dsp_${crypto.randomUUID()}`
                      : `adm_dsp_${Date.now()}`),
                });
              }}
              disabled={!customRefundAmount || refundMutation.isPending}
              className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              {refundMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Processing...
                </>
              ) : (
                `Confirm Refund (₹${parseFloat(customRefundAmount || "0").toFixed(2)})`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
