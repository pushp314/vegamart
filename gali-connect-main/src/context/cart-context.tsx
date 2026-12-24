import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Product, Vendor, CouponValidation } from "@/types";
import { api, formatErrorMessage } from "@/lib/api";
import { useAuth } from "@/context/auth-context";
import { useOptionalStorefront } from "@/context/storefront-context";
import { useLocation } from "@/hooks/use-location";
import { checkProductDeliverability } from "@/lib/deliverability";
import { getDefaultProductImage } from "@/lib/product-display";
import { toast } from "sonner";
import { Store, AlertTriangle, Trash2, ArrowRight } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const MAX_ITEM_QTY = 20;

export interface SelectedProductImage {
  id?: string;
  url: string;
}

export interface CartItem {
  id: string;
  product: Product;
  quantity: number;
  selectedVariant?: string;
  selectedImageId?: string;
  selectedImageUrl?: string;
}

export interface AppliedCouponInfo {
  code: string;
  type: "PERCENTAGE" | "FIXED" | "FREE_DELIVERY";
  discount: number;
}

interface CartContextType {
  items: CartItem[];
  vendorId: string | null;
  vendorName: string | null;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  taxRatePercent: number;
  discount: number;
  total: number;
  itemCount: number;
  appliedCoupon: string | null;
  appliedCouponData: AppliedCouponInfo | null;
  isFreeDelivery: boolean;
  addToCart: (
    product: Product,
    quantity?: number,
    variantLabel?: string,
    selectedImage?: SelectedProductImage,
  ) => boolean;
  updateQuantity: (id: string, qty: number) => void;
  removeItem: (id: string) => void;
  clearCart: () => void;
  applyCoupon: (code: string) => Promise<{ success: boolean; message: string }>;
  removeCoupon: () => void;
  summary?: any;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { activeAddress } = useLocation();
  const storefront = useOptionalStorefront();
  const storefrontVendorId = storefront?.vendor?.id ?? null;
  const cartStorageKey = storefrontVendorId
    ? `vegamart_cart_store_${storefrontVendorId}`
    : "vegamart_cart";
  const loadedStorageKeyRef = useRef<string | null>(null);

  const [items, setItems] = useState<CartItem[]>([]);
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [appliedCouponData, setAppliedCouponData] = useState<AppliedCouponInfo | null>(null);
  const [couponDiscount, setCouponDiscount] = useState<number>(0);

  // Store Change Modal State
  const [pendingItem, setPendingItem] = useState<{
    product: Product;
    quantity: number;
    variantLabel?: string;
    selectedImage?: SelectedProductImage;
  } | null>(null);

  const { data: settingsRes } = useQuery({
    queryKey: ["publicSettings"],
    queryFn: () => api.get<any>("/settings/public"),
    refetchInterval: 5000, // 5s live polling so rider online state updates multi-store mode live!
  });
  const settings = settingsRes?.data || {};

  const isVegaMartFleetEnabled = settings["platform.vegamart_delivery_enabled"] !== false;
  const hasActiveDeliveryPartners = !!settings.has_active_delivery_partners && isVegaMartFleetEnabled;
  // Multi-Store Ordering is enabled automatically when a Delivery Partner is Online,
  // but personal storefronts always enforce single-vendor cart isolation.
  const multiStoreEnabled = storefrontVendorId ? false : hasActiveDeliveryPartners;

  // Restore scoped cart from localStorage on mount and whenever active storefront changes
  useEffect(() => {
    try {
      const stored = localStorage.getItem(cartStorageKey);
      setItems(stored ? JSON.parse(stored) : []);
    } catch {
      setItems([]);
    }
    setAppliedCoupon(null);
    setAppliedCouponData(null);
    setCouponDiscount(0);
    setPendingItem(null);
    loadedStorageKeyRef.current = cartStorageKey;
  }, [cartStorageKey]);

  useEffect(() => {
    if (loadedStorageKeyRef.current !== cartStorageKey) return;
    try {
      localStorage.setItem(cartStorageKey, JSON.stringify(items));
    } catch (err) {
      void err;
    }
  }, [items, cartStorageKey]);

  const firstProduct = items.length > 0 ? items[0]?.product : null;
  const vendorId = firstProduct?.vendor_id || (firstProduct as any)?.vendorId || null;
  const currentVendorName =
    firstProduct?.vendor?.business_name ||
    (firstProduct?.vendor as any)?.name ||
    (vendorId ? vendorId.replace(/-/g, " ").toUpperCase() : "Current Store");

  const addToCartDirectly = (
    product: Product,
    quantity = 1,
    variantLabel?: string,
    selectedImage?: SelectedProductImage,
  ) => {
    const availableStock =
      typeof product.stock === "number" && product.stock > 0
        ? Math.min(MAX_ITEM_QTY, product.stock)
        : MAX_ITEM_QTY;
    const defaultImg = getDefaultProductImage(product);
    const resolvedImageId = selectedImage?.id ?? (!selectedImage?.url ? defaultImg?.id : undefined);
    const resolvedImageUrl =
      (selectedImage?.url && selectedImage.url.trim()) || defaultImg?.url || undefined;

    setItems((prev) => {
      const targetVariant = variantLabel || product.unit || "";
      const existingIndex = prev.findIndex(
        (i) => i.product.id === product.id && (i.selectedVariant || i.product.unit || "") === targetVariant,
      );

      if (existingIndex > -1) {
        const next = [...prev];
        const existing = next[existingIndex];
        const nextQty = existing.quantity + quantity;
        if (nextQty > availableStock) {
          toast.warning(`Only ${availableStock} units available in stock`);
        }
        next[existingIndex] = {
          ...existing,
          quantity: Math.min(nextQty, availableStock),
          ...(resolvedImageUrl
            ? { selectedImageId: resolvedImageId, selectedImageUrl: resolvedImageUrl }
            : {}),
        };
        return next;
      }

      const initialQty = Math.min(quantity, availableStock);
      return [
        ...prev,
        {
          id: `c_${Date.now()}`,
          product,
          quantity: initialQty,
          selectedVariant: variantLabel,
          ...(resolvedImageId ? { selectedImageId: resolvedImageId } : {}),
          ...(resolvedImageUrl ? { selectedImageUrl: resolvedImageUrl } : {}),
        },
      ];
    });
  };

  const addToCart = (
    product: Product,
    quantity = 1,
    variantLabel?: string,
    selectedImage?: SelectedProductImage,
  ): boolean => {
    // Deliverability & Multi-City Service Area evaluation
    const deliverability = checkProductDeliverability(product, activeAddress);
    if (
      !deliverability.isDeliverable &&
      (deliverability.reason === "DIFFERENT_CITY" || deliverability.reason === "OUT_OF_RADIUS")
    ) {
      toast.error(
        deliverability.message || "This product cannot be delivered to your selected location."
      );
      return false;
    }

    const isVendorClosed =
      product.vendor?.is_open === false ||
      (product.vendor as any)?.store_availability?.isOpen === false ||
      (product as any)?.vendor_is_open === false;

    if (isVendorClosed) {
      const nextTime = (product.vendor as any)?.store_availability?.nextOpenTime;
      toast.error(
        nextTime
          ? `This store is currently closed. Opens at ${nextTime}.`
          : "This store is currently closed and not accepting orders."
      );
      return false;
    }

    const isOutOfStock =
      product.is_available === false ||
      product.is_active === false ||
      (typeof product.stock === "number" && product.stock <= 0);

    if (isOutOfStock) {
      toast.error(`${product.name} is currently out of stock`);
      return false;
    }

    const pVendorId = product.vendor_id || (product as any).vendorId;
    if (storefrontVendorId && pVendorId && pVendorId !== storefrontVendorId) {
      toast.error(
        `Only products from ${storefront?.vendor?.business_name || "this store"} can be added to this cart.`,
      );
      return false;
    }
    const prevVendorId = items[0]?.product?.vendor_id || (items[0]?.product as any)?.vendorId;

    // Single Store Enforcement Rule when Delivery Partner is Offline
    if (
      !multiStoreEnabled &&
      items.length > 0 &&
      prevVendorId &&
      pVendorId &&
      prevVendorId !== pVendorId
    ) {
      // Trigger Store Changed Premium Modal Popup
      setPendingItem({ product, quantity, variantLabel, selectedImage });
      return false;
    }

    // Maximum Store Purchase Limit check when Multi-Store is Live
    const maxStoresPerOrder = Number(settings["platform.max_stores_per_order"] ?? 3);
    const uniqueVendorIds = new Set(
      items.map((i) => i.product.vendor_id || (i.product as any).vendorId).filter(Boolean)
    );
    if (
      multiStoreEnabled &&
      pVendorId &&
      !uniqueVendorIds.has(pVendorId) &&
      uniqueVendorIds.size >= maxStoresPerOrder
    ) {
      toast.warning(
        `Multi-store orders are limited to a maximum of ${maxStoresPerOrder} stores per order.`
      );
      return false;
    }

    addToCartDirectly(product, quantity, variantLabel, selectedImage);
    const label = [
      quantity > 1 ? `${quantity} ×` : null,
      product.name,
      variantLabel ? `(${variantLabel})` : null,
    ]
      .filter(Boolean)
      .join(" ");
    toast.success(`Added ${label} to cart`);
    return true;
  };

  const handleConfirmClearAndAdd = () => {
    if (!pendingItem) return;
    const availableStock =
      typeof pendingItem.product.stock === "number" && pendingItem.product.stock > 0
        ? Math.min(MAX_ITEM_QTY, pendingItem.product.stock)
        : MAX_ITEM_QTY;
    const initialQty = Math.min(pendingItem.quantity, availableStock);
    const defaultImg = getDefaultProductImage(pendingItem.product);
    const resolvedImageId =
      pendingItem.selectedImage?.id ?? (!pendingItem.selectedImage?.url ? defaultImg?.id : undefined);
    const resolvedImageUrl =
      (pendingItem.selectedImage?.url && pendingItem.selectedImage.url.trim()) ||
      defaultImg?.url ||
      undefined;

    setItems([
      {
        id: `c_${Date.now()}`,
        product: pendingItem.product,
        quantity: initialQty,
        selectedVariant: pendingItem.variantLabel,
        ...(resolvedImageId ? { selectedImageId: resolvedImageId } : {}),
        ...(resolvedImageUrl ? { selectedImageUrl: resolvedImageUrl } : {}),
      },
    ]);
    setAppliedCoupon(null);
    setAppliedCouponData(null);
    setCouponDiscount(0);
    toast.success(`Cart cleared & added ${pendingItem.product.name}`);
    setPendingItem(null);
  };

  const updateQuantity = (id: string, qty: number) => {
    if (qty <= 0) {
      removeItem(id);
      return;
    }
    const target = items.find((i) => i.id === id);
    const maxAvailable = typeof target?.product?.stock === "number" && target.product.stock > 0
      ? Math.min(MAX_ITEM_QTY, target.product.stock)
      : MAX_ITEM_QTY;

    if (qty > maxAvailable) {
      toast.warning(`Only ${maxAvailable} units available in stock`);
    }
    const capped = Math.min(maxAvailable, qty);
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, quantity: capped } : item)));
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const clearCart = () => {
    setItems([]);
    setAppliedCoupon(null);
    setAppliedCouponData(null);
    setCouponDiscount(0);
  };

  const applyCoupon = async (code: string) => {
    try {
      const cleanCode = code.trim().toUpperCase();
      const res = await api.post<any>("/coupons/validate", {
        code: cleanCode,
        items: items.map((item) => ({ product_id: item.product.id, quantity: item.quantity })),
      });
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || "Invalid or expired coupon code");
      }
      const coupon = res.data;
      setAppliedCoupon(cleanCode);
      const couponType = (coupon as any).type || (coupon.discount === 0 ? "FREE_DELIVERY" : "PERCENTAGE");
      setAppliedCouponData({
        code: cleanCode,
        type: couponType,
        discount: coupon.discount || 0,
      });
      setCouponDiscount(coupon.discount || 0);
      return {
        success: true,
        message:
          couponType === "FREE_DELIVERY"
            ? "Free Delivery coupon applied!"
            : `Coupon applied! Saved ₹${Number(coupon.discount || 0).toFixed(2)}`,
      };
    } catch (err: any) {
      return { success: false, message: err.message || "Failed to apply coupon" };
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setAppliedCouponData(null);
    setCouponDiscount(0);
  };

  const { isAuthenticated, isGuest } = useAuth();
  const canPreview = !!isAuthenticated && !isGuest && items.length > 0;

  // Authoritative totals come from the backend checkout preview endpoint, which
  // applies the exact same per-vendor delivery fee / free-delivery threshold /
  // tax / coupon rules as order creation. The frontend never re-implements those
  // business rules; the settings-based estimate below is only a fallback for
  // guests, who cannot call the preview endpoint.
  const previewRes = useQuery({
    queryKey: ["checkout-preview", storefrontVendorId ?? "marketplace", items, appliedCoupon],
    queryFn: async () => {
      const res = await api.post<{
        items_subtotal?: number;
        delivery_fee?: number;
        tax?: number;
        discount?: number;
        total?: number;
        coupon?: any;
      }>("/checkout/preview", {
        ...(storefrontVendorId ? { vendor_id: storefrontVendorId } : {}),
        coupon_code: appliedCoupon ?? undefined,
        items: items.map((item) => ({
          product_id: item.product.id,
          quantity: item.quantity,
          selected_unit: item.selectedVariant || item.product.unit,
          ...(item.selectedImageId ? { selected_image_id: item.selectedImageId } : {}),
          ...(item.selectedImageUrl ? { selected_image_url: item.selectedImageUrl } : {}),
        })),
      });
      if (!res.success) {
        throw new Error(formatErrorMessage(res.error, "Preview failed"));
      }
      return res.data;
    },
    enabled: canPreview,
    retry: false,
  });
  const preview = previewRes?.data;

  // Keep applied coupon synchronized with authoritative server calculations
  useEffect(() => {
    if (previewRes.data) {
      const p = previewRes.data;
      if (p.coupon) {
        setCouponDiscount(Number(p.discount ?? 0));
        setAppliedCouponData({
          code: p.coupon.code,
          type: p.coupon.type,
          discount: Number(p.discount ?? 0),
        });
      } else if (!appliedCoupon) {
        setCouponDiscount(0);
        setAppliedCouponData(null);
      }
    }
  }, [previewRes.data, appliedCoupon]);

  // If cart changes drop below coupon criteria (e.g. min order), automatically remove it and inform the user
  useEffect(() => {
    if (appliedCoupon && previewRes.isError) {
      const errorMsg =
        (previewRes.error as any)?.message || "Coupon is no longer applicable to your cart";
      setAppliedCoupon(null);
      setAppliedCouponData(null);
      setCouponDiscount(0);
      toast.warning(errorMsg);
    }
  }, [appliedCoupon, previewRes.isError, previewRes.error]);

  const localSubtotal = items.reduce((acc, item) => acc + item.product.price * item.quantity, 0);
  const subtotal = preview ? Number(preview.items_subtotal ?? localSubtotal) : localSubtotal;
  // Guest fallback mirrors the backend checkout `computeDeliveryFee`: the
  // vendor's own delivery_fee/free_delivery_min_order win, otherwise the global
  // settings apply, and a subtotal at/above the free-delivery threshold waives it.
  const vendorProfile = firstProduct?.vendor as (Vendor & { delivery_fee?: number }) | undefined;
  const vendorFee =
    typeof vendorProfile?.delivery_fee === "number" && vendorProfile.delivery_fee > 0
      ? vendorProfile.delivery_fee
      : null;
  const vendorFreeThreshold =
    typeof vendorProfile?.free_delivery_min_order === "number"
      ? vendorProfile.free_delivery_min_order
      : null;
  const settingsDeliveryFee = (settings["platform.delivery_fee"] as number) || 30;
  const settingsFreeThreshold = (settings["platform.free_delivery_threshold"] as number) || 0;
  const freeDeliveryThreshold = vendorFreeThreshold ?? settingsFreeThreshold;
  const baseDeliveryFee = vendorFee ?? settingsDeliveryFee;
  const isFreeDelivery = appliedCouponData?.type === "FREE_DELIVERY" || (preview as any)?.coupon?.type === "FREE_DELIVERY";
  const deliveryFee = isFreeDelivery
    ? 0
    : preview
      ? Number(preview.delivery_fee ?? 0)
      : subtotal > 0
        ? freeDeliveryThreshold > 0 && subtotal >= freeDeliveryThreshold
          ? 0
          : baseDeliveryFee
        : 0;
  const rawAdminTax = settings["platform.tax_rate_percent"];
  const taxRatePercent =
    rawAdminTax !== undefined && rawAdminTax !== null && rawAdminTax !== ""
      ? Number(rawAdminTax)
      : 5;
  const localTax = items.reduce((acc, item) => {
    const prodTax = item.product.tax_rate != null ? Number(item.product.tax_rate) : null;
    const itemTaxRate = prodTax != null && prodTax > 0 ? prodTax : taxRatePercent;
    const itemDiscount = localSubtotal > 0 ? (item.product.price * item.quantity / localSubtotal) * couponDiscount : 0;
    const itemTaxable = Math.max(0, item.product.price * item.quantity - itemDiscount);
    return acc + (itemTaxable * itemTaxRate) / 100;
  }, 0);
  const tax = preview ? Number(preview.tax ?? 0) : Math.round(localTax * 100) / 100;
  const discount = preview ? Number(preview.discount ?? couponDiscount) : couponDiscount;
  const total = preview
    ? Number(preview.total ?? 0)
    : Math.max(0, subtotal + deliveryFee + tax - discount);
  const itemCount = items.reduce((acc, item) => acc + item.quantity, 0);

  const pendingVendorName =
    pendingItem?.product?.vendor?.business_name ||
    (pendingItem?.product?.vendor as any)?.name ||
    "New Store";

  return (
    <CartContext.Provider
      value={{
        items,
        vendorId,
        vendorName: currentVendorName,
        subtotal,
        deliveryFee,
        tax,
        taxRatePercent,
        discount,
        total,
        itemCount,
        appliedCoupon,
        appliedCouponData,
        isFreeDelivery,
        addToCart,
        updateQuantity,
        removeItem,
        clearCart,
        applyCoupon,
        removeCoupon,
        summary: preview,
      }}
    >
      {children}

      {/* Single-Store Order Mode Premium Modal */}
      <Dialog open={!!pendingItem} onOpenChange={(open) => !open && setPendingItem(null)}>
        <DialogContent className="rounded-3xl border-border max-w-md p-6 shadow-2xl">
          <DialogHeader className="text-center space-y-3">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
              <Store className="h-8 w-8" />
            </div>
            <DialogTitle className="font-display text-lg font-bold text-foreground">
              Single-Store Order Mode 🔴
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
              Delivery Partner is currently offline, so multi-store delivery is temporarily limited.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs space-y-2 text-foreground">
            <div className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
              Cart currently has items from <span className="underline font-black">{currentVendorName}</span>
            </div>
            <p className="text-muted-foreground text-[11px] leading-relaxed">
              Multi-Store Ordering will unlock automatically as soon as a Delivery Partner comes online. Would you like to clear existing items from <strong>{currentVendorName}</strong> and order from <strong>{pendingVendorName}</strong> instead?
            </p>
          </div>

          <div className="space-y-2.5 pt-2">
            <button
              onClick={handleConfirmClearAndAdd}
              className="w-full rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-3 text-xs font-bold shadow-md flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <Trash2 className="h-4 w-4" />
              Clear Cart & Add from {pendingVendorName}
            </button>

            <button
              onClick={() => setPendingItem(null)}
              className="w-full rounded-2xl border border-border bg-card px-4 py-3 text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted transition-all"
            >
              Keep Existing Cart ({currentVendorName})
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </CartContext.Provider>
  );
}

export function getProductCartSummary(items: CartItem[], product: Product) {
  const matches = items.filter((i) => i.product.id === product.id);
  const totalQty = matches.reduce((sum, i) => sum + i.quantity, 0);
  const defaultUnit = product.unit || "";
  const primaryItem =
    matches.find((i) => (i.selectedVariant || i.product.unit || "") === defaultUnit) ??
    matches[matches.length - 1];
  return { totalQty, primaryItem };
}

export function getVariantCartQuantity(
  items: CartItem[],
  product: Product,
  variantLabel?: string,
): number {
  const target = variantLabel || product.unit || "";
  return items
    .filter(
      (i) => i.product.id === product.id && (i.selectedVariant || i.product.unit || "") === target,
    )
    .reduce((sum, i) => sum + i.quantity, 0);
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
