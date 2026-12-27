import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { toast } from "sonner";
import {
  Bike,
  Check,
  Loader2,
  Search,
  Filter,
  ShoppingBag,
  Clock,
  CheckCircle2,
  X,
  Phone,
  Store,
  User,
  CreditCard,
  Banknote,
  MapPin,
  ExternalLink,
  Sparkles,
  KeyRound,
  ShieldCheck,
  Receipt,
  Printer,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getDeliveryOptionInfo,
  getPaymentMethodInfo,
  getOrderStatusInfo,
} from "@/lib/order-helpers";
import { OrderItemThumbnail } from "@/components/marketplace/order-item-thumbnail";
import { getDefaultProductImage, resolveOrderItemImage } from "@/lib/product-display";
import { OrderInvoiceModal } from "@/components/orders/OrderInvoiceModal";
import { VendorDispatchRadar } from "@/components/vendor/VendorDispatchRadar";

type VendorOrdersSearch = {
  highlight?: string;
};

export const Route = createFileRoute("/vendor/orders")({
  validateSearch: (search: Record<string, unknown>): VendorOrdersSearch => {
    return {
      highlight: typeof search.highlight === "string" ? search.highlight : undefined,
    };
  },
  component: VendorOrdersPage,
});

function VendorOrdersPage() {
  const { highlight } = useSearch({ from: "/vendor/orders" });
  const queryClient = useQueryClient();
  const [rejectTarget, setRejectTarget] = useState<{ orderId: string; item: any } | null>(null);
  const [assignRiderTarget, setAssignRiderTarget] = useState<any | null>(null);
  const [riderName, setRiderName] = useState("");
  const [riderPhone, setRiderPhone] = useState("");
  const [riderVehicle, setRiderVehicle] = useState("");
  const [riderEta, setRiderEta] = useState("20");

  const { data: savedRidersRes, refetch: refetchSavedRiders } = useQuery({
    queryKey: ["vendorRiders"],
    queryFn: () => api.get<{ riders: any[]; pickup_point: any }>("/vendors/me/riders"),
  });
  const savedRiders: any[] = (savedRidersRes?.data as any)?.riders || [];

  const assignRiderMutation = useMutation({
    mutationFn: (data: {
      orderId: string;
      rider_name: string;
      rider_phone: string;
      vehicle_number?: string;
      estimated_minutes?: number;
    }) => api.post(`/vendors/orders/${data.orderId}/assign-rider`, data),
    onSuccess: (res: any) => {
      if (!res.success) {
        toast.error(res.error?.message || "Failed to assign rider");
        return;
      }
      toast.success("Shop delivery boy assigned! Order marked Out for Delivery.");
      setAssignRiderTarget(null);
      queryClient.invalidateQueries({ queryKey: ["vendorOrders"] });
      refetchSavedRiders();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to assign rider");
    },
  });
  const [otpTarget, setOtpTarget] = useState<any | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState(highlight || "");
  const [invoiceOrder, setInvoiceOrder] = useState<any | null>(null);

  useEffect(() => {
    if (highlight) {
      setSearchQuery(highlight);
      setStatusFilter("ALL");
      queryClient.invalidateQueries({ queryKey: ["vendorOrders"] });
      const timer = setTimeout(() => {
        const el =
          document.getElementById(`order-card-${highlight}`) ||
          document.querySelector(`[data-order-id="${highlight}"]`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [highlight, queryClient]);

  const playDing = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const oscillator = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();

      oscillator.connect(gainNode);
      gainNode.connect(audioCtx.destination);

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(880, audioCtx.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(440, audioCtx.currentTime + 0.1);

      gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
      gainNode.gain.linearRampToValueAtTime(1, audioCtx.currentTime + 0.05);
      gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.5);

      oscillator.start(audioCtx.currentTime);
      oscillator.stop(audioCtx.currentTime + 0.5);
    } catch (e) {}
  };

  const prevOrdersRef = useRef<Set<string>>(new Set());

  const { data: vendorRes } = useQuery({
    queryKey: ["vendorProfile"],
    queryFn: () => api.get<{ data: any }>("/vendors/me"),
  });
  const vendor = vendorRes?.data?.data || vendorRes?.data;

  const { data: ordersRes, isLoading: ordersLoading } = useQuery({
    queryKey: ["vendorOrders"],
    queryFn: () => api.get<any[]>("/orders/vendor"),
    enabled: !!vendor?.id,
  });
  const vendorOrders = ordersRes?.data || [];

  useEffect(() => {
    if (vendorOrders.length > 0) {
      const currentPendingIds = vendorOrders
        .filter((o: any) => o.status?.toUpperCase() === "PENDING")
        .map((o: any) => o.id);
      const hasNewPending = currentPendingIds.some((id: string) => !prevOrdersRef.current.has(id));
      if (hasNewPending && prevOrdersRef.current.size > 0) {
        playDing();
        toast.success("New order arrived!", { icon: "🔔" });
      }
      prevOrdersRef.current = new Set(currentPendingIds);
    }
  }, [vendorOrders]);

  // Filter orders
  const filteredOrders = vendorOrders.filter((o: any) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      (o.order_number && o.order_number.toLowerCase().includes(q)) ||
      (o.id && o.id.toLowerCase().includes(q)) ||
      (o.customer_name && o.customer_name.toLowerCase().includes(q)) ||
      (o.user?.name && o.user.name.toLowerCase().includes(q)) ||
      (o.customer?.name && o.customer.name.toLowerCase().includes(q));

    const isLive = [
      "CONFIRMED",
      "PREPARING",
      "PACKED",
      "READY_FOR_PICKUP",
      "OUT_FOR_DELIVERY",
    ].includes((o.status || "").toUpperCase());

    if (statusFilter === "ALL") return matchesSearch;
    if (statusFilter === "BOOKED") return matchesSearch && o.status?.toUpperCase() === "PENDING";
    if (statusFilter === "LIVE") return matchesSearch && isLive;
    if (statusFilter === "DELIVERED")
      return matchesSearch && o.status?.toUpperCase() === "DELIVERED";
    if (statusFilter === "CANCELLED")
      return (
        matchesSearch &&
        (o.status?.toUpperCase() === "CANCELLED" || o.status?.toUpperCase() === "REFUNDED")
      );
    return matchesSearch;
  });

  const updateOrderStatusMutation = useMutation({
    mutationFn: async ({
      orderId,
      status,
      otpCode,
    }: {
      orderId: string;
      status: string;
      otpCode?: string;
    }) => {
      const VENDOR_ORDER_STATUS_MAP: Record<string, string> = {
        accepted: "CONFIRMED",
        preparing: "PREPARING",
        packed: "PACKED",
        ready_for_pickup: "READY_FOR_PICKUP",
        out_for_delivery: "OUT_FOR_DELIVERY",
        delivered: "DELIVERED",
      };
      const res = await api.patch(`/vendors/orders/${orderId}/status`, {
        status: VENDOR_ORDER_STATUS_MAP[status] || status,
        otp_code: otpCode,
      });
      if (!res.success) {
        throw new Error(res.error?.message || "Failed to update order status");
      }
      return res;
    },
    onSuccess: () => {
      setOtpTarget(null);
      setOtpInput("");
      queryClient.invalidateQueries({ queryKey: ["vendorOrders"] });
      toast.success("Order status updated successfully");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to update order status");
    },
  });

  const rejectItemMutation = useMutation({
    mutationFn: async ({ orderId, itemId }: { orderId: string; itemId: string }) => {
      const res = await api.post(`/vendors/orders/${orderId}/items/${itemId}/reject`);
      if (!res.success) {
        throw new Error(res.error?.message || "Failed to reject item");
      }
      return res.data;
    },
    onSuccess: () => {
      setRejectTarget(null);
      toast.success("Item rejected. Order bill updated and customer notified.");
      queryClient.invalidateQueries({ queryKey: ["vendorOrders"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to reject item");
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight">Order Management</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage incoming live orders, update preparation status, and verify customer OTPs.
          </p>
        </div>
      </div>

      {/* Merchant Live Dispatch Radar (Bird's Eye View & 300m Pre-Arrival Proximity Alert) */}
      <VendorDispatchRadar orders={vendorOrders} vendorProfile={vendor} />

      {/* Filter Tabs & Search */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search by Order # or Customer name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-2xl border border-border bg-card pl-10 pr-4 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
          {[
            { id: "ALL", label: `All (${vendorOrders.length})` },
            {
              id: "BOOKED",
              label: `New Bookings (${vendorOrders.filter((o: any) => (o.status || "").toUpperCase() === "PENDING").length})`,
            },
            {
              id: "LIVE",
              label: `Active (${
                vendorOrders.filter((o: any) =>
                  [
                    "CONFIRMED",
                    "PREPARING",
                    "PACKED",
                    "READY_FOR_PICKUP",
                    "OUT_FOR_DELIVERY",
                  ].includes((o.status || "").toUpperCase()),
                ).length
              })`,
            },
            {
              id: "DELIVERED",
              label: `Delivered (${vendorOrders.filter((o: any) => o.status?.toUpperCase() === "DELIVERED").length})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-2 text-xs rounded-xl font-bold whitespace-nowrap transition-all ${
                statusFilter === tab.id
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Orders List */}
      {ordersLoading ? (
        <div className="flex justify-center py-16 text-muted-foreground gap-2 text-xs">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
          <span>Fetching orders...</span>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="rounded-3xl border border-border bg-card p-12 text-center space-y-3 shadow-xl">
          <ShoppingBag className="h-12 w-12 mx-auto text-emerald-500 opacity-60" />
          <h3 className="font-bold text-sm">No orders found</h3>
          <p className="text-xs text-muted-foreground max-w-xs mx-auto">
            {searchQuery
              ? "No orders match your search term."
              : "New customer orders will appear here in real-time."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((o: any) => {
            const getNextStatuses = (currentStatus: string, orderData: any) => {
              const statusFlow: Record<string, { status: string; label: string; color: string }[]> =
                {
                  PENDING: [
                    {
                      status: "accepted",
                      label: "Accept Order",
                      color: "bg-emerald-500 text-black hover:bg-emerald-400 font-bold",
                    },
                    {
                      status: "CANCELLED",
                      label: "Cancel Order",
                      color:
                        "bg-rose-100 text-rose-600 hover:bg-rose-200 font-bold border border-rose-200",
                    },
                  ],
                  CONFIRMED: [
                    {
                      status: "preparing",
                      label: "Start Preparing",
                      color: "bg-blue-600 text-white hover:bg-blue-500 font-bold",
                    },
                    {
                      status: "delivered",
                      label: "🔑 Verify OTP & Deliver",
                      color:
                        "bg-emerald-600 text-white hover:bg-emerald-500 font-bold border border-emerald-500",
                    },
                    {
                      status: "CANCELLED",
                      label: "Cancel Order",
                      color:
                        "bg-rose-100 text-rose-600 hover:bg-rose-200 font-bold border border-rose-200",
                    },
                  ],
                  PREPARING: [
                    {
                      status: "packed",
                      label: "Mark Packed",
                      color: "bg-indigo-600 text-white hover:bg-indigo-500 font-bold",
                    },
                    {
                      status: "delivered",
                      label: "🔑 Verify OTP & Deliver",
                      color:
                        "bg-emerald-600 text-white hover:bg-emerald-500 font-bold border border-emerald-500",
                    },
                  ],
                  PACKED: [
                    {
                      status: "ready_for_pickup",
                      label: "Ready for Pickup",
                      color: "bg-cyan-600 text-white hover:bg-cyan-500 font-bold",
                    },
                    {
                      status: "delivered",
                      label: "🔑 Verify OTP & Deliver",
                      color:
                        "bg-emerald-600 text-white hover:bg-emerald-500 font-bold border border-emerald-500",
                    },
                  ],
                  READY_FOR_PICKUP: [
                    {
                      status: "out_for_delivery",
                      label: "Out for Delivery",
                      color: "bg-amber-600 text-white hover:bg-amber-500 font-bold",
                    },
                    {
                      status: "delivered",
                      label: "🔑 Verify OTP & Deliver",
                      color:
                        "bg-emerald-600 text-white hover:bg-emerald-500 font-bold border border-emerald-500",
                    },
                  ],
                  OUT_FOR_DELIVERY: [
                    {
                      status: "delivered",
                      label: "🔑 Verify OTP & Complete",
                      color:
                        "bg-emerald-600 text-white hover:bg-emerald-500 font-bold border border-emerald-500",
                    },
                  ],
                };

              let available = statusFlow[currentStatus?.toUpperCase()] || [];
              const isMultiStore = Boolean(
                orderData?.master_order?._count?.orders && orderData.master_order._count.orders > 1,
              );
              const hasAssignedDeliveryPartner = Boolean(
                orderData?.delivery_partner_id ||
                orderData?.delivery_partner ||
                orderData?.master_order?.delivery_partner_id,
              );
              if (isMultiStore || hasAssignedDeliveryPartner) {
                // If it's a multi-store route or a delivery partner is assigned, the delivery partner handles final delivery
                available = available.filter(
                  (s) => s.status !== "delivered" && s.status !== "out_for_delivery",
                );
              }

              return available;
            };

            const nextStatuses = getNextStatuses(o.status, o);
            const dInfo = getDeliveryOptionInfo(o);
            const sInfo = getOrderStatusInfo(o.status);

            const itemsSubtotalVal = Number(o.items_subtotal || 0);
            const deliveryFeeVal = Number(o.delivery_fee || o.master_order?.delivery_fee || 0);
            const taxVal = Number(o.tax || o.master_order?.tax || 0);
            const discountVal = Number(o.discount || 0);
            const platformFeeVal = Number(o.platform_fee || o.master_order?.platform_fee || 0);
            const additionalChargesArr: any[] = Array.isArray(o.additional_charges)
              ? o.additional_charges
              : Array.isArray(o.master_order?.additional_charges)
                ? o.master_order.additional_charges
                : [];
            const filteredAdditionalCharges = additionalChargesArr.filter((ch: any) => {
              const key = String(ch.key || "").toUpperCase();
              const name = String(ch.name || ch.title || "").toLowerCase();
              if (
                platformFeeVal > 0 &&
                (key === "PLATFORM_FEE" ||
                  key === "HANDLING_PACKAGING_FEE" ||
                  name.includes("platform fee") ||
                  name.includes("handling fee"))
              ) {
                return false;
              }
              return true;
            });
            const additionalChargesSum = filteredAdditionalCharges.reduce(
              (acc: number, ch: any) => acc + Number(ch.amount || 0),
              0,
            );
            const computedBreakdownTotal = Math.max(
              0,
              itemsSubtotalVal +
                deliveryFeeVal +
                taxVal +
                platformFeeVal +
                additionalChargesSum -
                discountVal,
            );
            const rawOrderTotal = Number(o.total || o.master_order?.total_amount || 0);
            const effectiveOrderTotal =
              rawOrderTotal > 0 && Math.abs(rawOrderTotal - computedBreakdownTotal) < 0.01
                ? rawOrderTotal
                : computedBreakdownTotal > 0
                  ? computedBreakdownTotal
                  : rawOrderTotal;

            const pInfo = getPaymentMethodInfo(
              o.payment_method,
              o.payment_status,
              effectiveOrderTotal,
              dInfo.id === "self_pickup",
              o.payment?.amount != null ? Number(o.payment.amount) : null,
            );
            const DIcon = dInfo.icon;
            const SIcon = sInfo.icon;
            const PIcon = pInfo.icon;
            const isHighlighted = Boolean(
              highlight &&
              (o.id === highlight ||
                o.order_number === highlight ||
                o.id.toLowerCase().includes(highlight.toLowerCase()) ||
                o.order_number?.toLowerCase().includes(highlight.toLowerCase())),
            );

            return (
              <div
                key={o.id}
                id={`order-card-${o.id}`}
                data-order-id={o.id}
                className={`rounded-3xl border bg-card p-6 space-y-4 transition-all duration-300 ${
                  isHighlighted
                    ? "border-2 border-emerald-500 ring-4 ring-emerald-500/20 shadow-2xl scale-[1.005] bg-emerald-50/10 dark:bg-emerald-950/10"
                    : "border-border shadow-xl hover:shadow-2xl"
                }`}
              >
                {isHighlighted && (
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-black uppercase tracking-wider w-fit shadow-sm">
                    <Sparkles className="h-3.5 w-3.5" /> Selected Order
                  </div>
                )}

                {o.master_order?._count?.orders > 1 && (
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-600 text-white text-xs font-black uppercase tracking-wider w-fit shadow-sm">
                    <MapPin className="h-3.5 w-3.5" /> Multi-Store Route
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/50 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600 font-black text-sm uppercase">
                      #{o.order_number?.slice(-4) || o.id.slice(0, 4)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-bold text-sm text-foreground truncate uppercase">
                          Order #{o.order_number || `ORD-${o.id.slice(0, 6)}`}
                        </h3>
                        {o.invoice_number && (
                          <span className="text-[10.5px] font-mono font-bold text-muted-foreground bg-muted border border-border px-1.5 py-0.5 rounded">
                            Inv: {o.invoice_number}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        {new Date(o.created_at || Date.now()).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setInvoiceOrder(o)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 rounded-xl transition-colors shadow-2xs"
                      title="Print / View Tax Invoice & Packing Slip"
                    >
                      <Receipt className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Print Slip</span>
                    </button>
                    <div className="text-right">
                      <div className="font-display text-lg font-black text-emerald-600">
                        ₹{Number(o.total || 0).toLocaleString("en-IN")}
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider border ${sInfo.badgeBg}`}
                      >
                        <SIcon className="h-3 w-3" /> {sInfo.label}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Delivery Option & Payment Instruction Card */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Delivery Option */}
                  <div className="rounded-2xl bg-muted/30 border border-border/50 p-3.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Delivery Option Chosen
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${dInfo.colorClass}`}
                      >
                        <DIcon className="h-3 w-3" />
                        {dInfo.shortLabel}
                      </span>
                    </div>
                    <div className="font-bold text-foreground text-sm">{dInfo.label}</div>
                    <p className="text-muted-foreground text-[11px]">{dInfo.desc}</p>
                  </div>

                  {/* Payment Mode */}
                  <div className="rounded-2xl bg-muted/30 border border-border/50 p-3.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Payment Mode
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${pInfo.colorClass}`}
                      >
                        <PIcon className="h-3 w-3" />
                        {pInfo.shortLabel}
                      </span>
                    </div>
                    <div className="font-bold text-foreground text-sm flex items-center justify-between">
                      <span>{pInfo.label}</span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${pInfo.statusColorClass}`}
                      >
                        {pInfo.statusText}
                      </span>
                    </div>
                    <p className="text-muted-foreground text-[11px] font-medium leading-snug">
                      {pInfo.instruction}
                    </p>
                    {pInfo.isPartialAdvance && (
                      <div className="mt-1 pt-1 border-t border-border/50 text-[10.5px] font-bold text-teal-800 dark:text-teal-300">
                        {pInfo.summaryText}
                      </div>
                    )}
                  </div>
                </div>

                {/* Customer Details */}
                {(o.user || o.customer || o.address) && (
                  <div className="rounded-2xl bg-muted/30 p-3.5 text-xs space-y-2 border border-border/50">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Customer & Delivery Details
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <p className="font-semibold text-foreground">
                          {o.user?.name || o.customer?.name || o.customer_name || "Customer"}
                        </p>
                        {(o.user?.phone || o.customer?.phone || o.address?.phone) && (
                          <a
                            href={`tel:${o.customer?.phone || o.user?.phone || o.address?.phone}`}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-xl hover:bg-emerald-100 transition-colors mt-1"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            {o.customer?.phone || o.user?.phone || o.address?.phone}
                          </a>
                        )}
                        {(o.user?.email || o.customer?.email) && (
                          <p className="text-muted-foreground text-[11px] mt-1">
                            {o.user?.email || o.customer?.email}
                          </p>
                        )}
                      </div>
                      {o.address && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <p className="font-bold text-foreground flex items-center gap-1">
                              <MapPin className="h-3 w-3 text-emerald-600" />
                              {o.address.label || "Delivery Destination"}
                            </p>
                            {(() => {
                              const rawLat = o.customer_lat ?? o.address.latitude;
                              const rawLng = o.customer_lng ?? o.address.longitude;
                              const lat = rawLat != null && rawLat !== "" ? Number(rawLat) : NaN;
                              const lng = rawLng != null && rawLng !== "" ? Number(rawLng) : NaN;
                              const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
                              const isSnapshot = o.customer_lat != null && o.customer_lng != null;
                              return hasCoords ? (
                                <a
                                  href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] text-emerald-700 hover:underline flex items-center gap-0.5 font-bold"
                                  title={isSnapshot ? "Confirmed order destination pin" : "Legacy saved address pin (unverified)"}
                                >
                                  <ExternalLink className="h-2.5 w-2.5" /> {isSnapshot ? "Map" : "Map (legacy)"}
                                </a>
                              ) : (
                                <span className="text-[10px] font-bold text-amber-700">No GPS pin</span>
                              );
                            })()}
                          </div>
                          <p className="text-foreground font-medium leading-snug">
                            {o.address.full_address}
                          </p>
                          {o.address.landmark && (
                            <p className="text-[11px] text-muted-foreground">
                              <strong className="text-foreground">Landmark:</strong>{" "}
                              {o.address.landmark}
                            </p>
                          )}
                          <p className="text-[11px] text-muted-foreground">
                            {[
                              o.address.city,
                              o.address.state,
                              o.address.pincode ? `- ${o.address.pincode}` : "",
                              o.address.country || "India",
                            ]
                              .filter(Boolean)
                              .join(", ")}
                          </p>
                          {o.address.phone && (
                            <a
                              href={`tel:${o.address.phone}`}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline pt-0.5"
                            >
                              <Phone className="h-3 w-3 text-emerald-600" />
                              <span>Address Phone: {o.address.phone}</span>
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Assigned Delivery Partner */}
                {o.delivery_partner ? (
                  <div className="rounded-2xl bg-emerald-50/60 border border-emerald-200/70 p-4 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-2xl bg-emerald-600 text-white grid place-items-center shrink-0 shadow-sm">
                        <Bike className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                          Assigned Delivery Partner
                        </div>
                        <div className="font-bold text-foreground text-sm">
                          {o.delivery_partner.user?.name ||
                            o.delivery_partner.name ||
                            "Delivery Partner"}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {o.delivery_partner.vehicle_type
                            ? `${o.delivery_partner.vehicle_type}`
                            : "Delivery Vehicle"}{" "}
                          {o.delivery_partner.vehicle_number
                            ? `(${o.delivery_partner.vehicle_number})`
                            : ""}
                        </div>
                        {(o.eta_minutes != null ||
                          (o.delivery_partner as any).eta_minutes != null) && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-blue-800 dark:text-blue-300 bg-blue-100 dark:bg-blue-950 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800">
                            <Clock className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                            Delivery Boy ने{" "}
                            {o.eta_minutes || (o.delivery_partner as any).eta_minutes} मिनट का time
                            दिया है — Estimated Delivery:{" "}
                            {o.eta_minutes || (o.delivery_partner as any).eta_minutes} Minutes
                          </div>
                        )}
                      </div>
                    </div>

                    {(o.delivery_partner.user?.phone || o.delivery_partner.phone) && (
                      <a
                        href={`tel:${o.delivery_partner.user?.phone || o.delivery_partner.phone}`}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-2xl bg-emerald-600 text-white font-bold text-xs shadow-sm hover:bg-emerald-700 transition-colors shrink-0"
                      >
                        <Phone className="h-3.5 w-3.5" /> Call Partner
                      </a>
                    )}
                  </div>
                ) : dInfo.id !== "self_pickup" &&
                  o.status !== "CANCELLED" &&
                  o.status !== "REFUNDED" ? (
                  <div className="rounded-2xl bg-muted/20 border border-border/50 p-3 text-xs flex items-center gap-2.5 text-muted-foreground">
                    <Bike className="h-4 w-4 opacity-50 shrink-0" />
                    <span className="font-medium">
                      Assigned Delivery Partner:{" "}
                      <strong className="font-bold text-foreground">Not assigned</strong>
                    </span>
                  </div>
                ) : null}

                {/* Items & Summary */}
                {Array.isArray(o.items) && o.items.length > 0 && (
                  <div className="rounded-2xl border border-border overflow-hidden">
                    <div className="bg-muted/40 p-3 border-b border-border">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Order Items ({o.items.length})
                      </span>
                    </div>
                    <div className="divide-y divide-border/50">
                      {o.items.map((item: any, idx: number) => {
                        const itemImg = resolveOrderItemImage(item);
                        const fallbackImg = getDefaultProductImage(item.product)?.url ?? null;
                        const isRejected = item.status === "rejected";
                        return (
                          <div
                            key={idx}
                            className={`flex justify-between items-center p-3 text-xs bg-card hover:bg-muted/30 transition-colors ${
                              isRejected ? "bg-rose-50/20 opacity-60" : ""
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <OrderItemThumbnail
                                src={itemImg}
                                fallbackSrc={fallbackImg}
                                alt={item.product_name || item.name || "Item"}
                                className="h-10 w-10 rounded-xl bg-muted border border-border shrink-0"
                              />
                              <div className="flex flex-col min-w-0">
                                <span
                                  className={`font-bold ${
                                    isRejected
                                      ? "line-through text-muted-foreground"
                                      : "text-foreground"
                                  }`}
                                >
                                  {item.quantity}x{" "}
                                  <span className="font-medium ml-1">
                                    {item.product_name || item.name || item.product?.name || "Item"}
                                  </span>
                                </span>
                                {(item.selected_unit || item.unit || item.product?.unit) && (
                                  <span className="text-[10px] text-muted-foreground">
                                    ({item.selected_unit || item.unit || item.product?.unit})
                                  </span>
                                )}
                                {isRejected && (
                                  <span className="text-[10px] text-rose-600 font-bold mt-0.5">
                                    Rejected (Item removed & bill updated)
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <span
                                className={`font-semibold ${
                                  isRejected
                                    ? "line-through text-muted-foreground"
                                    : "text-foreground"
                                }`}
                              >
                                ₹
                                {Number(
                                  item.total_price || item.unit_price * item.quantity || 0,
                                ).toLocaleString("en-IN")}
                              </span>
                              {!isRejected &&
                                (o.status?.toUpperCase() === "PENDING" ||
                                  o.status?.toUpperCase() === "CONFIRMED") && (
                                  <button
                                    onClick={() => setRejectTarget({ orderId: o.id, item })}
                                    className="text-[10px] flex items-center gap-1 text-rose-600 hover:text-rose-700 font-bold px-2 py-0.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 transition-colors"
                                    disabled={rejectItemMutation.isPending}
                                  >
                                    <X className="h-3 w-3" /> Reject Item
                                  </button>
                                )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="bg-muted/10 p-3 space-y-1.5 border-t border-border/50 text-xs">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Accepted Items Subtotal</span>
                        <span>₹{itemsSubtotalVal.toLocaleString("en-IN")}</span>
                      </div>
                      {deliveryFeeVal > 0 && (
                        <div className="flex justify-between text-muted-foreground">
                          <span>Delivery Fee</span>
                          <span>+ ₹{deliveryFeeVal.toLocaleString("en-IN")}</span>
                        </div>
                      )}
                      {platformFeeVal > 0 && (
                        <div className="flex justify-between text-muted-foreground">
                          <span>Platform / Handling Fee</span>
                          <span>+ ₹{platformFeeVal.toLocaleString("en-IN")}</span>
                        </div>
                      )}
                      {filteredAdditionalCharges.map((ch: any, idx: number) => (
                        <div key={idx} className="flex justify-between text-muted-foreground">
                          <span>{ch.name || ch.title || "Extra Charge"}</span>
                          <span>+ ₹{Number(ch.amount || 0).toLocaleString("en-IN")}</span>
                        </div>
                      ))}
                      {taxVal > 0 && (
                        <div className="flex justify-between text-muted-foreground">
                          <span>Taxes / GST</span>
                          <span>+ ₹{taxVal.toLocaleString("en-IN")}</span>
                        </div>
                      )}
                      {discountVal > 0 && (
                        <div className="flex justify-between text-emerald-600 font-medium">
                          <span className="flex items-center gap-1">
                            Discount
                            {(o.coupon?.code || o.coupon_code || o.master_order?.coupon_code) && (
                              <span className="text-[10px] uppercase font-mono px-1 bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 rounded border border-emerald-300/40">
                                {o.coupon?.code || o.coupon_code || o.master_order?.coupon_code}
                              </span>
                            )}
                          </span>
                          <span>- ₹{discountVal.toLocaleString("en-IN")}</span>
                        </div>
                      )}
                      {Number(o.payment?.refund_amount ?? 0) > 0 && (
                        <div className="flex justify-between text-rose-600 font-medium">
                          <span>Refund for Rejected Item(s)</span>
                          <span>
                            - ₹{Number(o.payment?.refund_amount ?? 0).toLocaleString("en-IN")}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-foreground pt-1.5 border-t border-border/50 mt-1 text-sm">
                        <span>Total Payable / Paid</span>
                        <span className="text-emerald-600">
                          ₹{effectiveOrderTotal.toLocaleString("en-IN")}
                        </span>
                      </div>
                      {pInfo.isPartialAdvance && (
                        <div className="pt-2 border-t border-border/50 space-y-1 text-xs">
                          <div className="flex justify-between font-semibold text-emerald-700 dark:text-emerald-300">
                            <span>Advance Paid Online ({o.payment?.method || "UPI/Card"}):</span>
                            <span>- ₹{pInfo.advancePaid.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between font-bold text-amber-800 dark:text-amber-300">
                            <span>Balance Due at Store / Delivery:</span>
                            <span className="text-sm">₹{pInfo.balanceAmount.toFixed(2)}</span>
                          </div>
                        </div>
                      )}
                      <div className="pt-2 border-t border-border/50">
                        <button
                          type="button"
                          onClick={() => setInvoiceOrder(o)}
                          className="w-full flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 hover:bg-emerald-100/80 dark:bg-emerald-950/40 dark:hover:bg-emerald-900 border border-emerald-300/50 dark:border-emerald-800 py-2 rounded-xl transition-colors shadow-2xs"
                        >
                          <Receipt className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Print Packing Slip &amp; Tax Invoice</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* In-House Rider Badge & Share Task Link */}
                {(o.delivery_tracking?.history?.in_house_rider || o.in_house_rider) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs">
                    <div className="flex items-center gap-2">
                      <Bike className="h-4 w-4 text-amber-600" />
                      <span>
                        Shop Rider:{" "}
                        <strong>
                          {o.delivery_tracking?.history?.in_house_rider?.name ||
                            o.in_house_rider?.name}
                        </strong>{" "}
                        (
                        {o.delivery_tracking?.history?.in_house_rider?.phone ||
                          o.in_house_rider?.phone}
                        )
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const path = o.rider_task_url || `/rider/${o.id}`;
                        const url = `${window.location.origin}${path}`;
                        navigator.clipboard.writeText(url);
                        toast.success("Rider task link copied! WhatsApp it to your delivery boy.");
                      }}
                      className="inline-flex items-center gap-1 font-bold text-[11px] text-amber-800 dark:text-amber-300 hover:underline bg-amber-100 dark:bg-amber-900/50 px-2.5 py-1 rounded-xl"
                    >
                      <span>📋 Copy Delivery Boy Link</span>
                    </button>
                  </div>
                )}

                {/* Status Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-muted-foreground font-medium">Next Action:</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {o.status?.toUpperCase() !== "DELIVERED" &&
                      o.status?.toUpperCase() !== "CANCELLED" &&
                      o.status?.toUpperCase() !== "REFUNDED" && (
                        <button
                          type="button"
                          onClick={() => {
                            setAssignRiderTarget(o);
                            if (savedRiders.length > 0) {
                              setRiderName(savedRiders[0].name);
                              setRiderPhone(savedRiders[0].phone);
                              setRiderVehicle(savedRiders[0].vehicle_number || "");
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white px-4 py-2.5 text-xs font-bold shadow-md transition-all active:scale-95"
                        >
                          <Bike className="h-3.5 w-3.5" />
                          <span>
                            {o.delivery_tracking?.history?.in_house_rider || o.in_house_rider
                              ? "Reassign Rider"
                              : "Assign Shop Rider"}
                          </span>
                        </button>
                      )}
                    {nextStatuses.length > 0 ? (
                      nextStatuses.map((ns) => (
                        <button
                          key={ns.status}
                          onClick={() => {
                            if (ns.status === "CANCELLED") {
                              if (
                                window.confirm(
                                  "Are you sure you want to cancel this order? This action cannot be undone and will automatically initiate a refund if paid online.",
                                )
                              ) {
                                updateOrderStatusMutation.mutate({
                                  orderId: o.id,
                                  status: ns.status,
                                });
                              }
                            } else if (ns.status === "delivered") {
                              setOtpTarget(o);
                              setOtpInput("");
                            } else {
                              updateOrderStatusMutation.mutate({
                                orderId: o.id,
                                status: ns.status,
                              });
                            }
                          }}
                          className={`rounded-2xl px-5 py-2.5 text-xs shadow-md transition-all ${ns.color}`}
                        >
                          {ns.label}
                        </button>
                      ))
                    ) : o.status?.toUpperCase() === "CANCELLED" ||
                      o.status?.toUpperCase() === "REFUNDED" ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600">
                        <X className="h-4 w-4" /> Order{" "}
                        {o.status?.toUpperCase() === "REFUNDED" ? "Refunded" : "Cancelled"}
                      </span>
                    ) : o.status?.toUpperCase() === "DELIVERED" ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600">
                        <CheckCircle2 className="h-4 w-4" /> Order Completed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-sky-600">
                        <Bike className="h-4 w-4" /> Delivery in Progress
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delivery OTP Verification Dialog */}
      <Dialog
        open={!!otpTarget}
        onOpenChange={(open) => {
          if (!open) {
            setOtpTarget(null);
            setOtpInput("");
          }
        }}
      >
        <DialogContent className="rounded-3xl border-border max-w-sm">
          <DialogHeader>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 mb-1">
              <KeyRound className="h-6 w-6" />
            </div>
            <DialogTitle className="font-display text-center text-lg font-black text-foreground">
              Verify Delivery OTP
            </DialogTitle>
            <DialogDescription className="text-xs text-center leading-relaxed">
              Ask the customer for the 6-digit verification code shown on their live tracking screen
              to complete handover of order #{otpTarget?.order_number || otpTarget?.id?.slice(0, 6)}
              .
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <input
              type="text"
              maxLength={6}
              autoFocus
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              className="w-full text-center text-4xl tracking-[0.25em] rounded-2xl border border-border bg-muted/40 py-4 font-display font-black text-foreground focus:bg-background focus:outline-none focus:ring-2 focus:ring-emerald-500/30 transition-all placeholder:text-muted-foreground/30"
            />
            <div className="rounded-xl bg-muted/40 border border-border/50 p-2.5 text-center">
              <p className="text-[11px] text-muted-foreground leading-snug">
                🔒 Delivery can only be completed with the customer's OTP to ensure proof of
                delivery.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setOtpTarget(null);
                  setOtpInput("");
                }}
                className="flex-1 rounded-2xl border border-border py-3 text-xs font-bold hover:bg-muted/50 transition-colors"
                disabled={updateOrderStatusMutation.isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (otpInput.length !== 6) {
                    toast.error("Please enter a valid 6-digit OTP");
                    return;
                  }
                  updateOrderStatusMutation.mutate({
                    orderId: otpTarget.id,
                    status: "delivered",
                    otpCode: otpInput,
                  });
                }}
                disabled={updateOrderStatusMutation.isPending || otpInput.length !== 6}
                className="flex-1 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white py-3 text-xs font-bold shadow-md disabled:opacity-50 transition-all inline-flex items-center justify-center gap-1.5"
              >
                {updateOrderStatusMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                Verify & Deliver
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Assign Shop Rider Dialog */}
      <Dialog
        open={!!assignRiderTarget}
        onOpenChange={(open) => !open && setAssignRiderTarget(null)}
      >
        <DialogContent className="rounded-3xl border-border max-w-sm">
          <DialogHeader>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 mb-1">
              <Bike className="h-6 w-6" />
            </div>
            <DialogTitle className="font-display text-center text-lg font-black text-foreground">
              Assign Shop Delivery Boy
            </DialogTitle>
            <DialogDescription className="text-xs text-center leading-relaxed">
              Assign this order to your in-house staff. They will receive a turn-by-turn navigation link and customer can track them live!
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {savedRiders.length > 0 && (
              <div>
                <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                  Choose from Saved Staff
                </label>
                <select
                  onChange={(e) => {
                    const found = savedRiders.find((r) => r.phone === e.target.value);
                    if (found) {
                      setRiderName(found.name);
                      setRiderPhone(found.phone);
                      setRiderVehicle(found.vehicle_number || "");
                    }
                  }}
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold"
                >
                  <option value="">-- Or enter new delivery boy below --</option>
                  {savedRiders.map((r, i) => (
                    <option key={i} value={r.phone}>
                      {r.name} ({r.phone}) {r.vehicle_number ? `• ${r.vehicle_number}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                Rider Name *
              </label>
              <input
                type="text"
                placeholder="e.g. Ramesh Kumar"
                value={riderName}
                onChange={(e) => setRiderName(e.target.value)}
                className="w-full rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                Rider Phone (10 digits) *
              </label>
              <input
                type="tel"
                placeholder="e.g. 9876543210"
                value={riderPhone}
                onChange={(e) => setRiderPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                className="w-full rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                  Vehicle / Bike No.
                </label>
                <input
                  type="text"
                  placeholder="e.g. DL 01 AB 1234"
                  value={riderVehicle}
                  onChange={(e) => setRiderVehicle(e.target.value)}
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                  Est. Delivery Time
                </label>
                <select
                  value={riderEta}
                  onChange={(e) => setRiderEta(e.target.value)}
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold"
                >
                  <option value="15">15 mins</option>
                  <option value="20">20 mins</option>
                  <option value="30">30 mins</option>
                  <option value="45">45 mins</option>
                </select>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssignRiderTarget(null)}
                className="flex-1 rounded-2xl border border-border py-2.5 font-bold text-xs hover:bg-muted/50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  riderName.trim().length < 2 ||
                  riderPhone.trim().length < 10 ||
                  assignRiderMutation.isPending
                }
                onClick={() => {
                  if (assignRiderTarget) {
                    assignRiderMutation.mutate({
                      orderId: assignRiderTarget.id,
                      rider_name: riderName.trim(),
                      rider_phone: riderPhone.trim(),
                      vehicle_number: riderVehicle.trim() || undefined,
                      estimated_minutes: Number(riderEta) || 20,
                    });
                  }
                }}
                className="flex-1 rounded-2xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white py-2.5 font-bold text-xs shadow-md transition-all inline-flex items-center justify-center gap-1.5"
              >
                {assignRiderMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Bike className="h-4 w-4" />
                )}
                <span>Assign &amp; Dispatch</span>
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reject Item Confirmation Dialog */}
      <Dialog open={!!rejectTarget} onOpenChange={(open) => !open && setRejectTarget(null)}>
        <DialogContent className="rounded-3xl border-border max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display text-center text-rose-600 flex items-center justify-center gap-2">
              <X className="h-5 w-5" /> Reject Item?
            </DialogTitle>
            <DialogDescription className="text-xs text-center leading-relaxed">
              Are you sure you cannot fulfill{" "}
              <strong className="text-foreground">
                {rejectTarget?.item?.product_name || rejectTarget?.item?.name}
                {rejectTarget?.item?.selected_unit || rejectTarget?.item?.unit || rejectTarget?.item?.product?.unit
                  ? ` (${rejectTarget.item.selected_unit || rejectTarget.item.unit || rejectTarget.item.product?.unit})`
                  : ""}
              </strong>
              ?
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3 text-rose-800 text-[11px] space-y-1">
              <p className="font-semibold">Automatic updates will occur:</p>
              <ul className="list-disc list-inside space-y-0.5 text-[11px] text-rose-700">
                <li>This item is removed from the order bill.</li>
                <li>The order total is automatically recalculated.</li>
                <li>The customer is notified in real-time.</li>
                <li>Prepaid amounts are refunded automatically.</li>
              </ul>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="flex-1 rounded-2xl border border-border py-2.5 font-bold text-xs hover:bg-muted/50 transition-colors"
                disabled={rejectItemMutation.isPending}
              >
                Keep Item
              </button>
              <button
                type="button"
                onClick={() => {
                  if (rejectTarget) {
                    rejectItemMutation.mutate({
                      orderId: rejectTarget.orderId,
                      itemId: rejectTarget.item.id,
                    });
                  }
                }}
                disabled={rejectItemMutation.isPending}
                className="flex-1 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white py-2.5 font-bold text-xs shadow-md transition-colors inline-flex items-center justify-center gap-1.5"
              >
                {rejectItemMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <X className="h-4 w-4" />
                )}
                Reject & Update Bill
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Vendor Packing Slip & Tax Invoice Modal */}
      {invoiceOrder && (
        <OrderInvoiceModal
          order={invoiceOrder}
          isOpen={!!invoiceOrder}
          onClose={() => setInvoiceOrder(null)}
          isVendorSlip={true}
        />
      )}
    </div>
  );
}
