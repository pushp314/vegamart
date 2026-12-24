import { createFileRoute, Link, notFound, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Star,
  Clock,
  MapPin,
  Phone,
  Share2,
  ArrowRight,
  ArrowUpRight,
  ShieldCheck,
  ArrowLeft,
  Sparkles,
  Store,
  Bell,
  BellRing,
  Loader2,
  Navigation,
  AlertTriangle,
  Bike,
  ChevronDown,
  Search,
  X,
  MessageSquare,
  Download,
} from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, useMemo, useEffect, useCallback } from "react";
import { api, authStorage, getVendorDailyLocation, WS_BASE_URL, type DailyLocationData } from "@/lib/api";
import { checkVendorDeliverability, hasValidCoordinates } from "@/lib/deliverability";
import type { Vendor, Product } from "@/types";
import { useCart } from "@/context/cart-context";
import { useLocation } from "@/hooks/use-location";
import { ProductCard } from "@/components/marketplace/product-card";
import { MultiStoreLiveBadge } from "@/components/marketplace/MultiStoreLiveBadge";
import { VendorLocationCard } from "@/components/vendor/vendor-location-card";
import { ReviewModal } from "@/components/marketplace/review-modal";
import { calculateDistance, formatDistance } from "@/lib/utils/distance";
import { toast } from "sonner";
import { lazy, Suspense } from "react";
import { ClientOnly } from "@/components/system/client-only";
import { VendorBannerCarousel } from "@/components/marketplace/vendor-banner-carousel";
import { InstallShopModal } from "@/components/marketplace/InstallShopModal";
import {
  ActiveFilterSummary,
  BudgetFilter,
  SortFilter,
  VisualCategoryFilter,
  getSortOptionLabel,
} from "@/components/marketplace/filters";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import {
  getSocialPlatformMeta,
  sanitizeSafeSocialHref,
  SocialPlatformIcon,
  type VendorSocialLink,
} from "@/lib/social-platforms";
import { normalizeVendorBanners } from "@/lib/product-display";
import {
  buildShareVendorUrl,
  buildStorefrontPath,
  useOptionalStorefront,
} from "@/context/storefront-context";

const VendorMap =
  typeof window !== "undefined" ? lazy(() => import("@/components/vendor/vendor-map")) : () => null;

export const Route = createFileRoute("/vendors/$vendorId")({
  validateSearch: (search: Record<string, unknown>): { product?: string } => ({
    product: typeof search.product === "string" ? search.product : undefined,
  }),
  loader: async ({ params }) => {
    const res = await api.get<Vendor>(`/vendors/${params.vendorId}`);
    if (!res.success || !res.data) throw notFound();
    return { vendor: res.data };
  },
  head: ({ loaderData }) => {
    const vendor = loaderData?.vendor as any;
    const name = vendor?.business_name || "Vendor";
    const address = vendor?.address || vendor?.profile?.address || "";
    const cover =
      vendor?.banner_url ||
      vendor?.profile?.banner_url ||
      "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&h=600&fit=crop";
    return {
      meta: vendor
        ? [
            { title: `${name} — Vegamart` },
            { name: "description", content: `Order from ${name}. ${address}` },
            { property: "og:image", content: cover },
          ]
        : [{ title: "Vendor not found" }],
    };
  },
  component: VendorDetail,
});

function VendorDetail() {
  const { vendor: initialVendor } = Route.useLoaderData();
  const { vendorId } = Route.useParams();
  let pinnedProductId: string | undefined;
  try {
    pinnedProductId = useSearch({ from: "/vendors/$vendorId" }).product;
  } catch {
    pinnedProductId = undefined;
  }
  return (
    <VendorStorefrontContent
      initialVendor={initialVendor}
      vendorId={vendorId}
      pinnedProductId={pinnedProductId}
    />
  );
}

export function VendorStorefrontContent({
  initialVendor,
  vendorId,
  pinnedProductId,
  autoOpenInstall = false,
}: {
  initialVendor: Vendor;
  vendorId: string;
  pinnedProductId?: string;
  autoOpenInstall?: boolean;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const storefront = useOptionalStorefront();
  const isApprovedVendor = String(initialVendor.status || "approved").toLowerCase() === "approved";
  const initialSlug = initialVendor.slug;
  const expectedManifestHref = initialSlug
    ? `/store/${encodeURIComponent(initialSlug)}/manifest.webmanifest`
    : undefined;
  const {
    canInstall,
    browserKind,
    installContext,
    isIOSNonSafari,
    isAndroid,
    needsFullPageEntry,
    promptCheckSettled,
    install,
  } = usePwaInstall({
    expectedManifestHref,
    isVendorStorefrontContext: Boolean(storefront),
  });
  const [installModalOpen, setInstallModalOpen] = useState(false);

  const { data: liveVendorRes } = useQuery({
    queryKey: ["vendor", vendorId],
    queryFn: () => api.get<Vendor>(`/vendors/${vendorId}`),
    initialData: { success: true, data: initialVendor },
  });

  const vendor = liveVendorRes?.data || initialVendor;

  // Real-time stock subscription for products in this shop
  useEffect(() => {
    if (!vendorId || typeof window === "undefined") return;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(`${WS_BASE_URL}/shop/${vendorId}/stream`);
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === "product_stock_update" && payload.data) {
            const { product_id, stock, is_available } = payload.data;
            queryClient.setQueryData<any>(["vendor", vendorId], (old: any) => {
              if (!old?.data) return old;
              const products = (old.data.products || []).map((p: any) =>
                p.id === product_id ? { ...p, stock, is_available } : p,
              );
              return { ...old, data: { ...old.data, products } };
            });
            queryClient.invalidateQueries({ queryKey: ["products"] });
            queryClient.invalidateQueries({ queryKey: ["product", product_id] });
          }
        } catch {}
      };
    } catch {}

    return () => {
      if (ws) ws.close();
    };
  }, [vendorId, queryClient]);
  const profile: any = vendor?.profile || (vendor as any) || {};
  const { addToCart } = useCart();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isSubscribing, setIsSubscribing] = useState(false);

  const toggleSubscriptionMutation = useMutation({
    mutationFn: async () => {
      if (!authStorage.getAccessToken()) throw new Error("Please login to subscribe");
      const res = await api.post<any>("/users/me/subscriptions", { vendor_id: vendor.id });
      if (!res.success) throw new Error(res.error?.message || "Failed to subscribe");
      return res.data;
    },
    onSuccess: (data: any) => {
      setIsSubscribed(data?.subscribed);
      if (data?.subscribed) {
        toast.success(
          `You will now receive notifications when ${vendor.business_name || "the vendor"} is nearby! 🔔`,
        );
      } else {
        toast.info(`Unsubscribed from ${vendor.business_name || "the vendor"}'s alerts.`);
      }
    },
    onError: (err: any) => {
      toast.error(err.message);
    },
  });

  const handleNotifyMe = () => {
    toggleSubscriptionMutation.mutate();
  };

  // Pagination state for product catalog
  const [page, setPage] = useState(1);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCustomCategoryId, setSelectedCustomCategoryId] = useState<string>("all");
  const [selectedProductCategoryId, setSelectedProductCategoryId] = useState<string | null>(null);
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [sortOrder, setSortOrder] = useState<string>("relevance");
  const [vegOnly, setVegOnly] = useState<boolean>(false);
  const PAGE_SIZE = 100;

  useEffect(() => {
    setSelectedCustomCategoryId("all");
    setSelectedProductCategoryId(null);
    setMaxPrice(null);
    setSortOrder("relevance");
    setVegOnly(false);
    setPage(1);
    setAllProducts([]);
  }, [vendor.id]);

  // Debounce search input (300ms) — only reset pagination/products when the search query actually changes
  useEffect(() => {
    const nextSearch = searchQuery.trim();
    if (nextSearch === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(nextSearch);
      setPage(1);
      setAllProducts([]);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedSearch]);

  type VendorPublicCustomCategory = {
    id: string;
    vendor_id: string;
    name: string;
    image_url: string | null;
    product_count?: number;
  };

  type VendorFallbackProductCategory = {
    id: string;
    name: string;
    slug?: string;
    image_url?: string | null;
    icon?: string | null;
  };

  const { data: customCategoriesRes } = useQuery({
    queryKey: ["vendorPublicCustomCategories", vendor.id],
    queryFn: () =>
      api.get<VendorPublicCustomCategory[]>(`/vendors/${vendor.id}/custom-categories`),
  });

  const customCategories: VendorPublicCustomCategory[] = useMemo(() => {
    return Array.isArray(customCategoriesRes?.data) ? customCategoriesRes.data : [];
  }, [customCategoriesRes?.data]);

  const usingCustomCategories = customCategories.length > 0;

  const { data: fallbackCategoriesRes } = useQuery({
    queryKey: ["vendorPublicProductCategories", vendor.id],
    queryFn: () =>
      api.get<VendorFallbackProductCategory[]>(`/vendors/${vendor.id}/product-categories`),
    enabled: Boolean(vendor.id) && !usingCustomCategories,
  });

  const fallbackCategories: VendorFallbackProductCategory[] = useMemo(() => {
    return Array.isArray(fallbackCategoriesRes?.data) ? fallbackCategoriesRes.data : [];
  }, [fallbackCategoriesRes?.data]);

  const { data: socialLinksRes } = useQuery({
    queryKey: ["vendorSocialLinks", vendor.id],
    queryFn: () => api.get<VendorSocialLink[]>(`/vendors/${vendor.id}/social-links`),
    enabled: Boolean(vendor.id),
  });

  const activeSocialLinks = useMemo(() => {
    const raw = Array.isArray(socialLinksRes?.data) ? socialLinksRes.data : [];
    return raw.filter(
      (link) => link.is_active !== false && sanitizeSafeSocialHref(link.url, link.platform) !== null,
    );
  }, [socialLinksRes?.data]);

  const handleSelectCustomCategory = (categoryId: string) => {
    if (categoryId === selectedCustomCategoryId) return;
    setSelectedCustomCategoryId(categoryId);
    setPage(1);
    setAllProducts([]);
  };

  const handleSelectStoreCategory = (nextId: string | null) => {
    if (usingCustomCategories) {
      handleSelectCustomCategory(nextId ?? "all");
    } else {
      if (nextId === selectedProductCategoryId) return;
      setSelectedProductCategoryId(nextId);
      setPage(1);
      setAllProducts([]);
    }
  };

  const handleBudgetChange = (nextMax: number | null) => {
    setMaxPrice(nextMax);
    setPage(1);
    setAllProducts([]);
  };

  const handleSortChange = (nextSort: string) => {
    setSortOrder(nextSort);
    setPage(1);
    setAllProducts([]);
  };

  const handleVegOnlyChange = (nextVegOnly: boolean) => {
    setVegOnly(nextVegOnly);
    setPage(1);
    setAllProducts([]);
  };

  const clearAllStoreFilters = () => {
    setSearchQuery("");
    setDebouncedSearch("");
    setSelectedCustomCategoryId("all");
    setSelectedProductCategoryId(null);
    setMaxPrice(null);
    setSortOrder("relevance");
    setVegOnly(false);
    setPage(1);
    setAllProducts([]);
  };

  const {
    data: productsRes,
    isLoading,
    isFetching: isFetchingMore,
  } = useQuery({
    queryKey: [
      "products",
      {
        vendor_id: vendor.id,
        q: debouncedSearch,
        vendor_custom_category_id: usingCustomCategories ? selectedCustomCategoryId : "all",
        category_id: !usingCustomCategories ? selectedProductCategoryId ?? "all" : "all",
        max_price: maxPrice ?? "any",
        sort: sortOrder,
        veg_only: vegOnly,
      },
      page,
    ],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("vendor_id", vendor.id);
      params.set("per_page", String(PAGE_SIZE));
      params.set("page", String(page));
      if (debouncedSearch) {
        params.set("q", debouncedSearch);
      }
      if (usingCustomCategories && selectedCustomCategoryId && selectedCustomCategoryId !== "all") {
        params.set("vendor_custom_category_id", selectedCustomCategoryId);
      } else if (!usingCustomCategories && selectedProductCategoryId) {
        params.set("category_id", selectedProductCategoryId);
      }
      if (maxPrice !== null) {
        params.set("max_price", String(maxPrice));
      }
      if (sortOrder !== "relevance") {
        params.set("sort", sortOrder);
      }
      if (vegOnly) {
        params.set("is_vegetarian", "true");
      }
      return api.get<Product[]>(`/products?${params.toString()}`);
    },
    placeholderData: (previousData) => (page > 1 ? previousData : undefined),
  });

  const fetchedProducts: Product[] = useMemo(() => {
    if (Array.isArray(productsRes?.data)) {
      return productsRes.data;
    }
    return (productsRes?.data as any)?.rows || [];
  }, [productsRes?.data]);

  const totalProducts =
    productsRes?.pagination?.total ??
    (productsRes?.data as any)?.total ??
    fetchedProducts.length;

  useEffect(() => {
    if (page === 1) {
      setAllProducts(fetchedProducts);
    } else {
      setAllProducts((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const newProducts = fetchedProducts.filter((p) => !existingIds.has(p.id));
        return [...prev, ...newProducts];
      });
    }
    setIsLoadingMore(false);
  }, [fetchedProducts, page]);

  useEffect(() => {
    const currentCount = allProducts.length;
    setHasMore(fetchedProducts.length > 0 && currentCount < totalProducts);
  }, [allProducts.length, fetchedProducts.length, totalProducts]);

  const loadMore = useCallback(() => {
    if (!isLoadingMore && !isLoading && hasMore) {
      setIsLoadingMore(true);
      setPage((p) => p + 1);
    }
  }, [isLoadingMore, isLoading, hasMore]);

  const rawShowcase = allProducts;

  const showcase = useMemo(() => {
    if (!pinnedProductId) return rawShowcase;
    const sorted = [...rawShowcase];
    const idx = sorted.findIndex((p) => p.id === pinnedProductId);
    if (idx <= 0) return sorted;
    const [pinned] = sorted.splice(idx, 1);
    return [pinned, ...sorted];
  }, [rawShowcase, pinnedProductId]);

  const coverUrl =
    profile.banner_url ||
    "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&h=600&fit=crop";
  const logoUrl = profile.logo_url || null;

  const rawLat = profile.latitude ?? (vendor as any).latitude;
  const rawLng = profile.longitude ?? (vendor as any).longitude;
  const parsedLat = rawLat !== null && rawLat !== undefined && rawLat !== "" ? Number(rawLat) : NaN;
  const parsedLng = rawLng !== null && rawLng !== undefined && rawLng !== "" ? Number(rawLng) : NaN;
  const lat = Number.isFinite(parsedLat) ? parsedLat : null;
  const lng = Number.isFinite(parsedLng) ? parsedLng : null;

  const { activeAddress } = useLocation();
  const deliveryRadiusKm = Number(profile.delivery_radius_km || (vendor as any).delivery_radius_km || 10);
  const vendorCity = profile.city || (vendor as any).city || "";

  const deliverability = checkVendorDeliverability(
    {
      ...vendor,
      latitude: lat,
      longitude: lng,
      city: vendorCity,
      delivery_radius_km: deliveryRadiusKm,
    },
    activeAddress,
  );
  const distanceKm =
    deliverability.distanceKm ??
    (hasValidCoordinates(lat, lng) &&
    hasValidCoordinates(activeAddress?.latitude, activeAddress?.longitude)
      ? calculateDistance(activeAddress!.latitude!, activeAddress!.longitude!, lat!, lng!)
      : null);
  const isCityMismatch = deliverability.reason === "DIFFERENT_CITY";
  const isOutOfDeliveryRange =
    deliverability.reason === "DIFFERENT_CITY" || deliverability.reason === "OUT_OF_RADIUS";

  const ownerName = profile.owner_name || vendor.business_name || "Verified Merchant";
  const phone = profile.phone || (vendor as any).phone || null;
  const isRoaming =
    profile.vendor_type === "roaming" || profile.roaming === true || profile.roaming === "true";
  const isApprovedVendorStatus =
    isApprovedVendor && String(vendor.status || "approved").toLowerCase() === "approved";
  const isPersonalStoreEnabled = Boolean(
    vendor.personal_store_enabled ?? profile.personal_store_enabled,
  );
  const isPersonalStoreEligible =
    isApprovedVendorStatus &&
    Boolean(vendor.personal_store_eligible ?? isPersonalStoreEnabled);
  const showInstallShopButton = Boolean(
    isPersonalStoreEligible && vendor.slug && installContext !== "installed_vendor_pwa",
  );
  const storeInstallPath = vendor.slug
    ? `${buildStorefrontPath(vendor.slug)}?install=1`
    : "";
  const storeInstallUrl =
    typeof window !== "undefined" && storeInstallPath
      ? `${window.location.origin}${storeInstallPath}`
      : storeInstallPath;

  useEffect(() => {
    if (!autoOpenInstall || !showInstallShopButton || !storefront) return;
    if (!canInstall && !promptCheckSettled) return;
    setInstallModalOpen(true);
  }, [autoOpenInstall, showInstallShopButton, storefront, canInstall, promptCheckSettled]);

  const handleInstallShopClick = async () => {
    if (!showInstallShopButton || !vendor.slug) return;

    // Inside installed VegaMart marketplace PWA or an in-app WebView/unsupported
    // browser, show the modal with "Open in Chrome" + store's install URL & steps.
    if (
      installContext === "marketplace_pwa" ||
      installContext === "webview_or_unsupported"
    ) {
      setInstallModalOpen(true);
      return;
    }

    // Prefer a full-page entry to /store/:slug/?install=1 when not already loaded
    // with the vendor's manifest so Chromium inspects the vendor manifest cleanly.
    if (!storefront || needsFullPageEntry) {
      window.location.assign(storeInstallPath);
      return;
    }

    if (canInstall) {
      const outcome = await install();
      if (outcome === "accepted") {
        toast.success(`Installing ${vendor.business_name}...`);
        setInstallModalOpen(false);
        return;
      }
      if (outcome === "dismissed") {
        toast.info("Installation cancelled.");
        return;
      }
    }
    setInstallModalOpen(true);
  };
  const availability = (vendor as any)?.store_availability || (profile as any)?.store_availability;
  const isOpen = availability ? availability.isOpen : (profile.is_open ?? (vendor as any)?.is_open ?? true);
  const closedMessage = availability?.displayMessage || (
    availability?.nextOpenTime
      ? `This store is currently closed. Opens at ${availability.nextOpenTime}.`
      : "This store is currently closed."
  );
  const openMessage = availability?.nextCloseTime
    ? `Closes at ${availability.nextCloseTime}`
    : "Accepting Orders";

  // Fetch daily location for this vendor (must be after isRoaming declaration)
  const { data: dailyLocRes } = useQuery({
    queryKey: ["vendorDailyLocation", vendor.id],
    queryFn: () => getVendorDailyLocation(vendor.id),
    enabled: isRoaming,
  });

  const {
    data: reviewsRes,
    isLoading: loadingReviews,
    isError: reviewsQueryError,
    refetch: refetchReviews,
  } = useQuery({
    queryKey: ["vendorReviews", vendor.id],
    queryFn: async () => {
      const res = await api.get<{
        reviews: Array<{
          id: string;
          rating: number;
          title?: string | null;
          comment?: string | null;
          is_verified?: boolean;
          created_at: string;
          user?: { id: string; name: string; avatar_url?: string | null } | null;
        }>;
        summary?: {
          average_rating: number;
          total_reviews: number;
          distribution?: Array<{ stars: number; count: number }>;
        };
      }>(`/vendors/${vendor.id}/reviews?page=1&per_page=20`);
      if (!res.success) {
        throw new Error(res.error?.message || "Failed to load reviews.");
      }
      return res;
    },
  });

  const shopReviews = reviewsRes?.data?.reviews ?? [];
  const reviewSummary = reviewsRes?.data?.summary;
  const displayRating =
    reviewSummary && reviewSummary.total_reviews > 0
      ? reviewSummary.average_rating
      : typeof profile.rating === "number"
        ? profile.rating
        : Number(profile.rating || 0);
  const displayReviewCount =
    reviewSummary?.total_reviews ?? (typeof profile.review_count === "number" ? profile.review_count : 0);

  const dailyLocation: DailyLocationData | null = dailyLocRes?.data?.location ?? null;

  const handleShare = () => {
    const shareUrl =
      typeof window !== "undefined"
        ? buildShareVendorUrl(window.location.origin, vendor)
        : "";
    if (navigator.clipboard && shareUrl) {
      navigator.clipboard.writeText(shareUrl);
      toast.success("Store link copied to clipboard!");
    } else if (shareUrl) {
      toast.info("Share URL: " + shareUrl);
    }
  };

  const banners = useMemo(
    () => normalizeVendorBanners(profile),
    [profile?.banner_urls, profile?.banner_url],
  );

  return (
    <div className="min-h-screen bg-background text-foreground pb-28 md:pb-16">
      {/* Hero Cover Banner Carousel (3s auto-slide + swipe + manual nav) */}
      <VendorBannerCarousel
        banners={banners}
        businessName={vendor.business_name}
        autoSlideMs={3000}
      >
        {/* Top Controls */}
        <div className="absolute top-4 left-4 right-4 z-10 flex items-center justify-between">
          {!storefront ? (
            <Link
              to="/vendors"
              aria-label="Back"
              className="grid h-10 w-10 place-items-center rounded-full bg-background/80 backdrop-blur-md shadow-md text-foreground hover:bg-background transition-all"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              onClick={handleShare}
              aria-label="Share Store"
              className="grid h-10 w-10 place-items-center rounded-full bg-background/80 backdrop-blur-md shadow-md text-foreground hover:bg-background transition-all"
            >
              <Share2 className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Live Status Badge */}
        <div className="absolute bottom-4 left-4 z-10 flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full backdrop-blur-md px-3 py-1 text-xs font-black text-white shadow-md ${
              isOpen ? "bg-emerald-500/90" : "bg-rose-600/90"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${isOpen ? "bg-white animate-pulse" : "bg-rose-200"}`}
            />
            {isRoaming
              ? isOpen
                ? "🟢 LIVE ROAMING CART"
                : "🔴 CART OFFLINE"
              : isOpen
                ? `🟢 STORE OPEN NOW${availability?.nextCloseTime ? ` • Closes at ${availability.nextCloseTime}` : ""}`
                : `🔴 STORE CLOSED${availability?.nextOpenTime ? ` • Opens at ${availability.nextOpenTime}` : ""}`}
          </span>
        </div>
      </VendorBannerCarousel>

      {/* Main Vendor Header Card */}
      <main
        data-personal-store-enabled={isPersonalStoreEnabled ? "true" : "false"}
        data-personal-store-eligible={isPersonalStoreEligible ? "true" : "false"}
        className="mx-auto max-w-6xl px-4 md:px-6 lg:px-8 relative -mt-16 z-20 space-y-6"
      >
        <section className="rounded-3xl bg-card border p-6 md:p-8 shadow-xl space-y-5">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={vendor.business_name}
                  className="h-20 w-20 md:h-24 md:w-24 rounded-2xl object-cover ring-4 ring-background shadow-md shrink-0"
                />
              ) : (
                <span className="grid h-20 w-20 md:h-24 md:w-24 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-emerald-700 ring-4 ring-background shadow-md">
                  <Store className="h-9 w-9" />
                </span>
              )}
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-2xl md:text-3xl font-black tracking-tight text-foreground">
                    {vendor.business_name}
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 text-xs font-extrabold px-2.5 py-0.5">
                    <ShieldCheck className="h-3.5 w-3.5" /> Verified
                  </span>
                </div>

                <p className="text-xs text-muted-foreground font-semibold">
                  By <strong className="text-foreground">{ownerName}</strong> •{" "}
                  {profile.category || "Fresh Produce & Grocery"}
                </p>

                <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                  <button
                    onClick={() => setReviewOpen(true)}
                    className="inline-flex items-center gap-1 font-bold text-amber-500 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-800 hover:bg-amber-100 transition-colors cursor-pointer"
                  >
                    <Star className="h-3.5 w-3.5 fill-amber-400" />
                    {Number(displayRating || 0).toFixed(1)}
                    <span className="text-muted-foreground font-normal ml-0.5">
                      ({displayReviewCount})
                    </span>
                  </button>

                  <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                    <MapPin className="h-3.5 w-3.5" />{" "}
                    {distanceKm != null
                      ? `${distanceKm.toFixed(1)} km away`
                      : profile.city || "Local Store"}
                  </span>

                  <span className="inline-flex items-center gap-1 text-muted-foreground font-medium">
                    <Clock className="h-3.5 w-3.5" />{" "}
                    {profile.estimated_delivery_time ||
                      profile.delivery_configs?.estimated_delivery_time ||
                      "20-30 mins"}
                  </span>

                  {availability?.todaySchedule && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full border border-border">
                      <Clock className="h-3 w-3 text-emerald-600" />{" "}
                      {availability.todaySchedule.is_closed
                        ? "Closed Today"
                        : `${availability.todaySchedule.open_time} - ${availability.todaySchedule.close_time}`}
                    </span>
                  )}

                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full border border-border">
                    <Bike className="h-3 w-3 text-emerald-600" /> Max {deliveryRadiusKm} km Radius
                  </span>
                </div>
              </div>
            </div>

            {/* Direct Action CTAs */}
            <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto pt-2 md:pt-0 border-t md:border-t-0 border-border">
              {phone ? (
                <a
                  href={`tel:${phone}`}
                  className="flex-1 md:flex-initial inline-flex items-center justify-center gap-2 rounded-2xl border bg-muted hover:bg-muted/80 text-foreground font-bold text-xs h-11 px-5 transition-colors"
                >
                  <Phone className="h-4 w-4 text-emerald-600" /> Call Store
                </a>
              ) : (
                <span className="flex-1 md:flex-initial inline-flex items-center justify-center gap-2 rounded-2xl border bg-muted/50 text-muted-foreground font-bold text-xs h-11 px-5 cursor-not-allowed opacity-60">
                  <Phone className="h-4 w-4" /> No Phone
                </span>
              )}
              <button
                onClick={handleNotifyMe}
                disabled={toggleSubscriptionMutation.isPending}
                className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                  isSubscribed
                    ? "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100"
                    : "bg-white text-foreground border-border hover:bg-muted"
                }`}
              >
                {toggleSubscriptionMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : isSubscribed ? (
                  <>
                    <BellRing className="h-4 w-4 text-amber-600 animate-pulse" /> Subscribed
                  </>
                ) : (
                  <>
                    <Bell className="h-4 w-4" /> Notify Me
                  </>
                )}
              </button>
              <button
                onClick={handleShare}
                className="flex-1 md:flex-initial inline-flex items-center justify-center gap-2 rounded-2xl bg-primary text-primary-foreground font-bold text-xs h-11 px-5 shadow-md hover:bg-primary/90 transition-colors whitespace-nowrap"
              >
                <Share2 className="h-4 w-4 shrink-0" /> Share Store
              </button>
              {showInstallShopButton && (
                <button
                  type="button"
                  onClick={handleInstallShopClick}
                  className="flex-1 md:flex-initial inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-600 text-white font-bold text-xs h-11 px-5 shadow-md hover:bg-emerald-500 transition-colors whitespace-nowrap"
                >
                  <Download className="h-4 w-4 shrink-0" /> Download Store
                </button>
              )}
            </div>
          </div>

          {/* Out of Delivery Radius Geo-Fence Banner */}
          {isOutOfDeliveryRange && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-950 dark:text-amber-200 text-xs font-medium">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <span className="font-bold">
                  {isCityMismatch
                    ? `Delivery Not Available in ${activeAddress?.city || "Your City"}`
                    : `Your Location is Outside Store Delivery Range (${distanceKm ? `${distanceKm.toFixed(1)} km away` : ""})`}
                </span>
                <p className="text-[11px] text-muted-foreground">
                  {isCityMismatch
                    ? `${vendor.business_name} operates in ${vendorCity}. Delivery is unavailable until exact coordinates confirm your location is within ${deliveryRadiusKm} km.`
                    : `${vendor.business_name} delivers within a ${deliveryRadiusKm} km radius of its store location. You can still browse products or select Self Pickup during checkout.`}
                </p>
              </div>
            </div>
          )}

          {/* Multi-Store Live Network Status Badge (hidden in personal storefront mode) */}
          {!storefront && <MultiStoreLiveBadge />}

          {/* Address & Operational Info */}
          {profile.address && (
            <div className="rounded-2xl bg-muted/60 p-3.5 text-xs text-muted-foreground flex items-center gap-2 border">
              <MapPin className="h-4 w-4 text-emerald-600 shrink-0" />
              <span className="font-semibold text-foreground truncate">{profile.address}</span>
            </div>
          )}

          {/* Vendor Social Media Links */}
          {activeSocialLinks.length > 0 && (
            <div
              className="rounded-2xl border border-border/80 bg-muted/30 p-2.5 sm:p-3.5 space-y-2.5"
              aria-label="Vendor social media links"
            >
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Connect &amp; Links
                </span>
                <span className="text-[11px] font-medium text-muted-foreground/80">
                  {activeSocialLinks.length} {activeSocialLinks.length === 1 ? "link" : "links"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 sm:gap-2">
                {activeSocialLinks.map((link, idx) => {
                  const meta = getSocialPlatformMeta(link.platform);
                  const href = sanitizeSafeSocialHref(link.url, link.platform);
                  if (!href) return null;
                  const displayLabel = link.label?.trim() || meta.name;
                  const isOddTrailing =
                    activeSocialLinks.length % 2 === 1 && idx === activeSocialLinks.length - 1;
                  return (
                    <a
                      key={link.id}
                      href={href}
                      target={href.startsWith("mailto:") ? undefined : "_blank"}
                      rel={href.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                      title={displayLabel}
                      aria-label={displayLabel}
                      className={`group flex items-center gap-2 rounded-xl border border-border/80 bg-card px-2 py-1.5 sm:px-2.5 sm:py-2 shadow-2xs transition-all hover:border-emerald-500/50 hover:shadow-sm active:scale-[0.98] min-w-0 ${
                        isOddTrailing ? "col-span-2 sm:col-span-1" : ""
                      }`}
                    >
                      <span
                        className={`grid h-7 w-7 sm:h-8 sm:w-8 shrink-0 place-items-center rounded-lg border ${meta.badgeClass}`}
                      >
                        <SocialPlatformIcon
                          platform={link.platform}
                          icon={link.icon}
                          className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                        />
                      </span>
                      <span className="flex-1 min-w-0 truncate text-[11.5px] sm:text-xs font-semibold text-foreground">
                        {displayLabel}
                      </span>
                      <ArrowUpRight className="hidden sm:block h-3.5 w-3.5 shrink-0 text-muted-foreground/50 group-hover:text-emerald-600 transition-colors" />
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Shop Location on Map */}
        {!isRoaming && lat != null && lng != null && (
          <section className="rounded-3xl bg-card border p-5 md:p-6 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-emerald-600" />
              <h2 className="font-display text-lg font-bold text-foreground">Shop location</h2>
              {typeof distanceKm === "number" && (
                <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                  <Navigation className="h-3.5 w-3.5 text-emerald-600" />{" "}
                  {formatDistanceLabel(distanceKm)} away
                </span>
              )}
            </div>
            <div className="h-[240px] md:h-[300px] overflow-hidden rounded-2xl border relative z-0">
              <ClientOnly>
                <Suspense fallback={<div className="h-full w-full bg-muted animate-pulse" />}>
                  <VendorMap
                    lat={lat}
                    lng={lng}
                    businessName={vendor.business_name}
                    address={profile.address || ""}
                    deliveryRadiusKm={deliveryRadiusKm}
                  />
                </Suspense>
              </ClientOnly>
            </div>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
            >
              <Navigation className="h-3.5 w-3.5" /> Get directions
            </a>
          </section>
        )}

        {/* Today's Location (for roaming vendors with active daily location) */}
        {isRoaming && dailyLocation && dailyLocation.is_active && (
          <VendorLocationCard
            location={dailyLocation}
            vendor={{
              business_name: vendor.business_name,
              category: profile.category,
              logo_url: profile.logo_url,
              rating: profile.rating,
              review_count: profile.review_count,
              is_verified: vendor.is_verified,
              roaming: true,
            }}
          />
        )}

        {/* Available Products Catalog */}
        <div className="space-y-4">
          {/* Store Closed Warning Banner */}
          {!isOpen && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-rose-800 dark:text-rose-200 flex items-center gap-3 shadow-xs">
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <p className="text-sm font-bold">{closedMessage}</p>
                <p className="text-xs text-rose-700/80 dark:text-rose-300/80">
                  You can browse the catalogue, but ordering and checkout are currently disabled until the store reopens.
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-xl font-black text-foreground flex items-center gap-2">
              <Store className="h-5 w-5 text-emerald-600" /> Available Catalog & Menu
            </h2>
            <span className="text-xs font-bold text-muted-foreground">
              {showcase.length} {showcase.length === 1 ? "item" : "items"} available
            </span>
          </div>

          {/* Dedicated Vendor-Scoped Product Search Bar */}
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products in this store..."
              className="w-full rounded-2xl border border-border bg-card pl-10 pr-10 py-3 text-sm font-medium placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all shadow-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Store Category Filter (vendor custom categories, or meaningful DB fallback categories when absent) */}
          <VisualCategoryFilter
            title="Shop by Category"
            items={usingCustomCategories ? customCategories : fallbackCategories}
            selectedId={
              usingCustomCategories
                ? selectedCustomCategoryId === "all"
                  ? null
                  : selectedCustomCategoryId
                : selectedProductCategoryId
            }
            onSelect={(nextId) => handleSelectStoreCategory(nextId)}
            allLabel="All Products"
            seeAllLabel={
              (usingCustomCategories && selectedCustomCategoryId !== "all") ||
              (!usingCustomCategories && selectedProductCategoryId !== null)
                ? "Show All"
                : undefined
            }
            onSeeAll={() => handleSelectStoreCategory(null)}
          />

          <BudgetFilter maxPrice={maxPrice} onChange={handleBudgetChange} />

          <SortFilter
            sort={sortOrder}
            onSortChange={handleSortChange}
            vegOnly={vegOnly}
            onVegOnlyChange={handleVegOnlyChange}
          />

          <ActiveFilterSummary
            categoryName={
              usingCustomCategories
                ? customCategories.find((c) => c.id === selectedCustomCategoryId)?.name
                : fallbackCategories.find((c) => c.id === selectedProductCategoryId)?.name
            }
            onClearCategory={() => handleSelectStoreCategory(null)}
            maxPrice={maxPrice}
            onClearBudget={() => handleBudgetChange(null)}
            sortLabel={getSortOptionLabel(sortOrder)}
            onClearSort={() => handleSortChange("relevance")}
            vegOnly={vegOnly}
            onClearVegOnly={() => handleVegOnlyChange(false)}
            searchQuery={debouncedSearch}
            onClearSearch={() => {
              setSearchQuery("");
              setDebouncedSearch("");
              setPage(1);
              setAllProducts([]);
            }}
            onClearAll={clearAllStoreFilters}
            resultCount={showcase.length}
          />

          {pinnedProductId && showcase[0]?.id === pinnedProductId && (
            <div className="flex items-center gap-2 rounded-2xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
              You selected <span className="font-bold">{showcase[0]?.name}</span> — it's shown
              first.
            </div>
          )}

          {isLoading ? (
            <div className="rounded-3xl border bg-card p-12 text-center text-sm font-semibold text-muted-foreground">
              Loading store items...
            </div>
          ) : (debouncedSearch ||
              selectedCustomCategoryId !== "all" ||
              selectedProductCategoryId !== null ||
              maxPrice !== null ||
              sortOrder !== "relevance" ||
              vegOnly) &&
            showcase.length === 0 ? (
            <div className="rounded-3xl border bg-card p-10 text-center space-y-3">
              <Search className="h-10 w-10 text-muted-foreground mx-auto opacity-40" />
              <h3 className="font-bold text-base text-foreground">
                No products found matching your filter
              </h3>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                {debouncedSearch
                  ? `No products found matching “${searchQuery}” in this selection. Try checking for typos or resetting filters.`
                  : "No active products match this category or budget filter."}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={clearAllStoreFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500 transition-colors"
                >
                  <X className="h-3.5 w-3.5" /> Clear All Filters
                </button>
              </div>
            </div>
          ) : showcase.length === 0 ? (
            <div className="rounded-3xl border bg-card p-12 text-center space-y-3">
              <Store className="h-10 w-10 text-muted-foreground mx-auto opacity-50" />
              <h3 className="font-bold text-base text-foreground">No products available</h3>
              <p className="text-xs text-muted-foreground">
                This store has not added items to their catalog yet. Check back soon!
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
                {showcase.map((p) => (
                  <div key={p.id} className={p.id === pinnedProductId ? "relative" : ""}>
                    {p.id === pinnedProductId && (
                      <span className="absolute -top-2 -right-1 z-10 rounded-full bg-amber-500 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-white shadow-sm">
                        Selected
                      </span>
                    )}
                    <ProductCard
                      key={p.id}
                      linkTo={storefront ? "/store/$vendorSlug/products/$productId" : undefined}
                      linkParams={
                        storefront
                          ? { vendorSlug: storefront.vendorSlug, productId: p.id }
                          : undefined
                      }
                      product={{
                        ...p,
                        vendor: {
                          ...(p.vendor || vendor),
                          is_open: isOpen,
                        },
                      }}
                    />
                  </div>
                ))}
              </div>

              {/* Load More Button */}
              {hasMore && !isLoading && showcase.length > 0 && (
                <div className="mt-6 flex justify-center">
                  <button
                    onClick={loadMore}
                    disabled={isLoadingMore || isFetchingMore}
                    className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-6 py-3 text-xs font-bold hover:bg-muted transition-colors disabled:opacity-50"
                  >
                    {isLoadingMore || isFetchingMore ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading more...
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-4 w-4" />
                        Load More Products
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Customer Reviews Section */}
        <section
          aria-labelledby="vendor-reviews-heading"
          className="rounded-3xl bg-card border p-5 md:p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2
                id="vendor-reviews-heading"
                className="font-display text-xl font-black text-foreground flex items-center gap-2"
              >
                <MessageSquare className="h-5 w-5 text-amber-500" />
                Customer Reviews
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {displayReviewCount > 0
                  ? `${Number(displayRating || 0).toFixed(1)} average rating from ${displayReviewCount} ${displayReviewCount === 1 ? "review" : "reviews"}`
                  : "Verified customer feedback for this store"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-primary text-primary-foreground font-bold text-xs px-4 py-2.5 shadow-sm hover:bg-primary/90 transition-colors shrink-0"
            >
              <Star className="h-3.5 w-3.5 fill-current" /> Write a Review
            </button>
          </div>

          {loadingReviews ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs font-semibold text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" /> Loading reviews...
            </div>
          ) : reviewsQueryError ? (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6 text-center space-y-2">
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                Could not load shop reviews right now.
              </p>
              <button
                type="button"
                onClick={() => refetchReviews()}
                className="rounded-xl bg-primary text-primary-foreground px-3.5 py-1.5 text-xs font-bold"
              >
                Retry
              </button>
            </div>
          ) : shopReviews.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center space-y-2">
              <Star className="h-8 w-8 text-amber-400/70 mx-auto" />
              <p className="text-sm font-bold text-foreground">No reviews yet</p>
              <p className="text-xs text-muted-foreground">
                Be the first customer to share your experience with {vendor.business_name}.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border rounded-2xl border bg-background/40 overflow-hidden">
              {shopReviews.map((rev) => (
                <article key={rev.id} className="p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-foreground">
                        {rev.user?.name || "Customer"}
                      </span>
                      {rev.is_verified && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-bold">
                          <ShieldCheck className="h-3 w-3" /> Verified
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {new Date(rev.created_at).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5" aria-label={`Rated ${rev.rating} out of 5`}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`h-3.5 w-3.5 ${
                          star <= rev.rating
                            ? "fill-amber-400 text-amber-400"
                            : "text-muted-foreground/30"
                        }`}
                      />
                    ))}
                  </div>
                  {rev.title && (
                    <h3 className="text-xs font-bold text-foreground pt-0.5">{rev.title}</h3>
                  )}
                  {rev.comment && (
                    <p className="text-xs sm:text-sm text-muted-foreground whitespace-pre-wrap break-words leading-relaxed">
                      {rev.comment}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      <ReviewModal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        targetId={vendor.id}
        targetName={vendor.business_name}
        targetType="vendor"
        onSuccess={() => {
          setReviewOpen(false);
          queryClient.invalidateQueries({ queryKey: ["vendorReviews", vendor.id] });
          queryClient.invalidateQueries({ queryKey: ["vendor", vendor.id] });
          queryClient.invalidateQueries({ queryKey: ["vendors"] });
        }}
      />

      <InstallShopModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        vendorName={vendor.business_name}
        vendorSlug={vendor.slug}
        logoUrl={logoUrl}
        installUrl={storeInstallUrl}
        canNativeInstall={canInstall}
        awaitingNativePrompt={autoOpenInstall && browserKind === "chromium" && !promptCheckSettled}
        browserKind={browserKind}
        installContext={installContext}
        isIOSNonSafari={isIOSNonSafari}
        isAndroid={isAndroid}
        onNativeInstall={async () => {
          const outcome = await install();
          if (outcome === "accepted") {
            toast.success(`Installing ${vendor.business_name}...`);
            setInstallModalOpen(false);
          }
        }}
      />
    </div>
  );
}

function formatDistanceLabel(km: number): string {
  return formatDistance(km);
}
