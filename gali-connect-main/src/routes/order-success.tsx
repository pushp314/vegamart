import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { CheckCircle2, Package, MapPin, Store, Bike, Calendar, User, Banknote, Copy, Check, KeyRound } from "lucide-react";
import { OrderTracker } from "@/components/marketplace/order-tracker";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { getDeliveryOptionInfo, getPaymentMethodInfo } from "@/lib/order-helpers";
import { OrderItemThumbnail } from "@/components/marketplace/order-item-thumbnail";
import { getDefaultProductImage, resolveOrderItemImage } from "@/lib/product-display";
import { formatAmount } from "@/lib/format";
import { useOptionalStorefront } from "@/context/storefront-context";
import { toast } from "sonner";
import { useState } from "react";

export const Route = createFileRoute("/order-success")({
  head: () => ({ meta: [{ title: "Order placed — Vegamart" }] }),
  validateSearch: (search: Record<string, unknown>): { orderId?: string } => ({
    orderId: (search.orderId as string) || undefined,
  }),
  component: OrderSuccess,
});

function OrderSuccess() {
  const { orderId } = useSearch({ from: "/order-success" });
  return <OrderSuccessContent orderId={orderId} />;
}

export function OrderSuccessContent({ orderId }: { orderId?: string }) {
  const storefront = useOptionalStorefront();
  const [copiedOtp, setCopiedOtp] = useState(false);

  const { data: orderRes } = useQuery({
    queryKey: ["order", orderId, storefront?.vendor?.id ?? "marketplace"],
    queryFn: () =>
      api.get<{ data: any }>(
        storefront?.vendor?.id
          ? `/orders/${orderId}?vendor_id=${storefront.vendor.id}`
          : `/orders/${orderId}`,
      ),
    enabled: !!orderId,
  });

  const order = orderRes?.data?.data || orderRes?.data;

  const orderNumber = order?.order_number || orderId || "—";
  const vendorName =
    order?.vendor?.business_name || order?.vendor?.profile?.owner_name || "Your Vendor";
  const deliveryAddress = order?.address?.full_address
    ? `${order.address.full_address}${order.address.landmark ? `, ${order.address.landmark}` : ""}`
    : "Your delivery address";
  const orderStatus = String(order?.status || "pending").toLowerCase();
  const otpCode = order?.otp_code || order?.delivery_otp;

  const dInfo = getDeliveryOptionInfo(order);
  const pInfo = getPaymentMethodInfo(
    order?.payment_method,
    order?.payment_status,
    Number(order?.total_amount || order?.total || 0),
    dInfo.id === "self_pickup",
    order?.payment?.amount != null ? Number(order.payment.amount) : null
  );
  const DIcon = dInfo.icon;
  const PIcon = pInfo.icon;

  return (
    <div className="min-h-screen bg-background grid place-items-center px-4 py-10">
      <div className="w-full max-w-lg text-center space-y-6">
        <div className="relative mx-auto grid h-20 w-20 place-items-center">
          <div className="absolute inset-0 animate-ping rounded-full bg-emerald-200/60" />
          <div className="relative grid h-20 w-20 place-items-center rounded-full bg-primary text-primary-foreground shadow-glow">
            <CheckCircle2 className="h-10 w-10" />
          </div>
        </div>

        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
            Order Confirmed Successfully!
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm text-muted-foreground">
            Thank you! Your order has been placed and sent to the merchant.
          </p>
        </div>

        {/* Live Order Tracker */}
        <OrderTracker status={orderStatus} />

        {/* Delivery OTP Card */}
        {otpCode && (
          <div className="rounded-3xl border border-rose-500/30 bg-gradient-to-r from-rose-500/10 via-amber-500/10 to-rose-500/5 p-4 shadow-soft text-left flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-bold text-rose-600 text-xs">
                <KeyRound className="h-4 w-4" /> Secure Delivery OTP
              </div>
              <div className="text-2xl font-black font-mono tracking-[0.2em] text-foreground">
                {otpCode}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Share this 6-digit OTP with your delivery partner or store counter upon receiving items.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(String(otpCode));
                setCopiedOtp(true);
                toast.success("Delivery OTP copied to clipboard!");
                setTimeout(() => setCopiedOtp(false), 2500);
              }}
              className="px-3.5 py-2 rounded-xl bg-card border shadow-xs text-xs font-bold shrink-0 hover:bg-muted transition-colors flex items-center gap-1 text-foreground"
            >
              {copiedOtp ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-muted-foreground" />}
              {copiedOtp ? "Copied" : "Copy"}
            </button>
          </div>
        )}

        <div className="rounded-3xl bg-card border shadow-soft overflow-hidden text-left divide-y text-xs">
          <div className="flex items-center justify-between p-3.5">
            <span className="text-muted-foreground font-semibold">Order Number</span>
            <span className="font-bold tabular-nums text-foreground">#{orderNumber}</span>
          </div>
          <div className="flex items-center justify-between p-3.5">
            <span className="text-muted-foreground font-semibold">Delivery Option</span>
            <span className={`inline-flex items-center gap-1.5 font-bold px-2.5 py-0.5 rounded-full border ${dInfo.colorClass}`}>
              <DIcon className="h-3.5 w-3.5" /> {dInfo.label}
            </span>
          </div>
          <div className="flex items-center justify-between p-3.5">
            <span className="text-muted-foreground font-semibold">Vendor</span>
            <span className="font-bold text-foreground flex items-center gap-1">
              <Store className="h-3.5 w-3.5 text-primary" /> {vendorName}
            </span>
          </div>
          {dInfo.id === "self_pickup" ? (
            <div className="p-3.5 bg-purple-50/60 dark:bg-purple-950/30 space-y-1">
              <div className="flex items-center gap-1.5 text-purple-900 dark:text-purple-300 font-bold">
                <Store className="h-4 w-4 shrink-0 text-purple-700" /> Store Counter Pickup Location
              </div>
              <p className="text-muted-foreground text-[11px]">
                {order?.vendor?.address || "Pick up directly at the merchant's store counter upon ready notification."}
              </p>
            </div>
          ) : (
            <div className="flex items-center gap-2 p-3.5 bg-emerald-50/60 dark:bg-emerald-950/30">
              <MapPin className="h-4 w-4 text-primary shrink-0" />
              <span className="text-foreground font-semibold">{deliveryAddress}</span>
            </div>
          )}

          {/* Payment Breakdown Card */}
          <div className="p-3.5 space-y-2 bg-muted/20">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground font-semibold">Payment Status</span>
              <span className={`inline-flex items-center gap-1 font-bold px-2.5 py-0.5 rounded-full border ${pInfo.colorClass}`}>
                <PIcon className="h-3.5 w-3.5" /> {pInfo.label}
              </span>
            </div>
            {pInfo.isPartialAdvance ? (
              <div className="space-y-1.5 pt-1 border-t">
                <div className="flex justify-between text-emerald-700 dark:text-emerald-300 font-bold">
                  <span>✓ Advance Paid Online:</span>
                  <span className="tabular-nums font-black">₹{pInfo.advancePaid.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-amber-800 dark:text-amber-300 font-black bg-amber-50 dark:bg-amber-950/40 p-2 rounded-xl border border-amber-200 dark:border-amber-900/50">
                  <span className="flex items-center gap-1">
                    <Banknote className="h-3.5 w-3.5 text-amber-700" /> Balance to Pay at Store:
                  </span>
                  <span className="tabular-nums font-black">₹{pInfo.balanceAmount.toFixed(2)}</span>
                </div>
                <div className="text-[11px] text-center font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-950/60 py-1 px-2 rounded-lg border border-emerald-200">
                  {pInfo.summaryText}
                </div>
              </div>
            ) : (
              <div className="flex justify-between items-center pt-1 border-t font-bold">
                <span>{pInfo.method === "COD" ? "Total Payable on Delivery:" : "Total Paid Online:"}</span>
                <span className="tabular-nums text-emerald-600 font-black text-sm">
                  ₹{Number(order?.total_amount || order?.total || 0).toFixed(2)}
                </span>
              </div>
            )}
          </div>

          {/* Ordered Items Snapshot */}
          {Array.isArray(order?.items) && order.items.length > 0 && (
            <div className="p-3.5 space-y-2.5 bg-background/60">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Ordered Items ({order.items.length})
              </div>
              <div className="space-y-2">
                {order.items.map((item: any, idx: number) => {
                  const thumbSrc = resolveOrderItemImage(item);
                  const fallbackSrc = getDefaultProductImage(item.product)?.url ?? null;
                  return (
                    <div key={item.id || idx} className="flex items-center gap-3">
                      <OrderItemThumbnail
                        src={thumbSrc}
                        fallbackSrc={fallbackSrc}
                        alt={item.product_name || item.name || "Item"}
                        className="h-11 w-11 rounded-xl bg-muted border border-border shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-foreground truncate">
                          {item.quantity}x {item.product_name || item.name || "Item"}
                        </div>
                        {(item.selected_unit || item.unit || item.product?.unit) && (
                          <div className="text-[10.5px] text-muted-foreground truncate">
                            {item.selected_unit || item.unit || item.product?.unit}
                          </div>
                        )}
                      </div>
                      <span className="font-bold tabular-nums text-foreground shrink-0">
                        ₹{formatAmount(Number(item.total_price ?? Number(item.unit_price || 0) * Number(item.quantity || 1)), 2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Pay Online Option for COD Orders */}
          {order?.payment_method === "COD" && order?.payment_status !== "PAID" && (
            <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-500/5 border border-emerald-500/30 flex flex-col sm:flex-row items-center justify-between gap-3 text-left">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-xs text-foreground">
                  <span className="text-base">💳</span> Want to Pay Online Instead?
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  You can pay digitally anytime or when the delivery partner arrives via UPI, QR, or Card.
                </p>
              </div>
              <Link
                to={storefront ? "/store/$vendorSlug/orders/$orderId/track" : "/orders/$orderId/track"}
                params={
                  storefront
                    ? ({ vendorSlug: storefront.vendorSlug, orderId: orderId || "" } as never)
                    : ({ orderId: orderId || "" } as never)
                }
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 font-bold text-xs bg-emerald-500 hover:bg-emerald-400 text-black px-4 py-2 rounded-xl shadow-xs transition-colors shrink-0"
              >
                Pay Online / UPI QR →
              </Link>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row pt-2">
          <Link
            to={storefront ? "/store/$vendorSlug/orders/$orderId/track" : "/orders/$orderId/track"}
            params={
              storefront
                ? ({ vendorSlug: storefront.vendorSlug, orderId: orderId || "" } as never)
                : ({ orderId: orderId || "" } as never)
            }
            className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 text-white font-extrabold text-xs h-12 shadow-md hover:bg-emerald-700 transition-colors"
          >
            <Bike className="h-4 w-4" /> Track Order Live 🛵
          </Link>
          <Link
            to={storefront ? storefront.storePath("/orders") : "/orders"}
            className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-primary text-primary-foreground font-semibold text-xs h-12 shadow-xs hover:bg-primary/90"
          >
            <Package className="h-4 w-4" /> View All Orders
          </Link>
        </div>
      </div>
    </div>
  );
}
