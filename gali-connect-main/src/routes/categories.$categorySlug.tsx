import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, useEffect } from "react";
import { Star, ChevronLeft, ChevronRight, Clock, Search, Store, X } from "lucide-react";
import { AppHeader } from "@/components/layout/app-header";
import { PullToRefresh } from "@/components/system/pull-to-refresh";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getNearbyDailyLocations, type DailyLocationData } from "@/lib/api";
import type { Vendor, Category, VendorProfile, Product } from "@/types";
import { useLocation } from "@/hooks/use-location";
import { InlineCartButton } from "@/components/marketplace/product-card";
import { checkProductDeliverability, checkVendorDeliverability, hasValidCoordinates } from "@/lib/deliverability";
import { formatAmount } from "@/lib/format";
import {
  ActiveFilterSummary,
  FilterToolbar,
  PRODUCT_SORT_OPTIONS,
  VENDOR_SORT_OPTIONS,
  getSortOptionLabel,
  isMobileOrElectronicsContext,
} from "@/components/marketplace/filters";

export const Route = createFileRoute("/categories/$categorySlug")({
  head: ({ params }) => ({
    meta: [
      {
        title:
          params.categorySlug === "all"
            ? "All Categories — Vegamart"
            : `${params.categorySlug.replace(/-/g, " ")} — Vegamart`,
      },
      { name: "description", content: "Browse local vendors selling this category near you." },
    ],
  }),
  component: CategoryPage,
});

type DailyLocationWithDistance = DailyLocationData & { distance_km?: number };

function CategoryPage() {
  const { categorySlug } = Route.useParams();
  const navigate = useNavigate();
  const { activeAddress, displayLocation, selectedCity } = useLocation();
  const queryClient = useQueryClient();

  const [viewMode, setViewMode] = useState<"vendors" | "products">("vendors");
  const [activeSubcategory, setActiveSubcategory] = useState<string | null>(null);
  const [minPrice, setMinPrice] = useState<number | null>(null);
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const [productSort, setProductSort] = useState<string>("relevance");
  const [vegOnly, setVegOnly] = useState<boolean>(false);
  const [vendorSort, setVendorSort] = useState<string>("relevance");
  const [vendorOpenOnly, setVendorOpenOnly] = useState<boolean>(false);
  const [productsPage, setProductsPage] = useState(1);

  useEffect(() => {
    setProductsPage(1);
  }, [
    categorySlug,
    activeSubcategory,
    minPrice,
    maxPrice,
    selectedBrand,
    productSort,
    vegOnly,
    selectedCity,
    activeAddress?.latitude,
    activeAddress?.longitude,
  ]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["vendors"] }),
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["categories"] }),
    ]);
  };

  const { data: catsRes, isLoading: loadingCats } = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories"),
  });
  const categories = useMemo(
    () => (catsRes?.data || []).filter((c) => c.is_active !== false),
    [catsRes?.data],
  );
  const isAllCategory = categorySlug.toLowerCase() === "all";

  const activeCategory = useMemo(() => {
    if (isAllCategory) return null;
    return categories.find((c) => c.slug === categorySlug || c.id === categorySlug) || null;
  }, [categories, categorySlug, isAllCategory]);

  const sidebarItems = useMemo(() => {
    if (isAllCategory) {
      return categories.filter((c) => !c.parent_id);
    }
    if (!activeCategory) return [];
    const children = categories.filter((c) => c.parent_id === activeCategory.id);
    if (children.length > 0) return children;
    if (activeCategory.parent_id) {
      return categories.filter((c) => c.parent_id === activeCategory.parent_id);
    }
    // Fallback to all top-level categories if no children exist
    return categories.filter((c) => !c.parent_id);
  }, [categories, activeCategory, isAllCategory]);

  const isShowingSubcategories = useMemo(() => {
    if (isAllCategory || !activeCategory || sidebarItems.length === 0) return false;
    // If the first item in sidebar has a parent_id, then we are showing subcategories
    return !!sidebarItems[0].parent_id;
  }, [sidebarItems, activeCategory, isAllCategory]);

  const handleSidebarClick = (category: Category | null) => {
    if (category === null) {
      setActiveSubcategory(null);
      setSelectedBrand(null);
      if (!isShowingSubcategories && !isAllCategory) {
        navigate({ to: "/categories/$categorySlug", params: { categorySlug: "all" } });
      }
      return;
    }

    const nextElectronics = isMobileOrElectronicsContext({
      categoryName: category.name,
      categorySlug: category.slug,
    });
    if (!nextElectronics) {
      setSelectedBrand(null);
    }

    if (isShowingSubcategories) {
      setActiveSubcategory(category.id);
    } else {
      // Navigating to a different top-level category
      setActiveSubcategory(null);
      navigate({ to: "/categories/$categorySlug", params: { categorySlug: category.slug } });
    }
  };

  const hasCoords = hasValidCoordinates(activeAddress?.latitude, activeAddress?.longitude);
  const {
    data: vendorsRes,
    isLoading: loadingVendors,
    isError: vendorsError,
    refetch: refetchVendors,
  } = useQuery({
    queryKey: [
      "categoryVendors",
      isAllCategory ? "all" : activeCategory?.id,
      activeSubcategory,
      vendorSort,
      vendorOpenOnly ? "open" : "all",
      hasCoords ? `${activeAddress?.latitude},${activeAddress?.longitude}` : selectedCity,
    ],
    queryFn: () => {
      const params = new URLSearchParams({ per_page: "100" });
      if (hasCoords) {
        params.set("lat", String(activeAddress!.latitude));
        params.set("lng", String(activeAddress!.longitude));
      } else if (selectedCity) {
        params.set("city", selectedCity);
      }
      if (!isAllCategory) {
        if (activeSubcategory) {
          params.set("subcategory_id", activeSubcategory);
        } else if (activeCategory) {
          params.set("category_id", activeCategory.id);
        }
      }
      if (vendorSort !== "relevance") {
        params.set("sort", vendorSort);
      }
      if (vendorOpenOnly) {
        params.set("is_open", "true");
      }
      return api.get<Vendor[]>(`/vendors?${params.toString()}`);
    },
    enabled: (isAllCategory || !!activeCategory) && viewMode === "vendors",
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: productsRes,
    isLoading: loadingProducts,
    isError: productsError,
    refetch: refetchProducts,
  } = useQuery({
    queryKey: [
      "categoryProducts",
      isAllCategory ? "all" : activeCategory?.id,
      activeSubcategory,
      minPrice ?? "any",
      maxPrice ?? "any",
      selectedBrand || "all",
      productSort,
      vegOnly ? "veg" : "all",
      hasCoords ? `${activeAddress?.latitude},${activeAddress?.longitude}` : selectedCity,
      productsPage,
    ],
    queryFn: () => {
      const params = new URLSearchParams({ per_page: "24", page: String(productsPage) });
      if (hasCoords) {
        params.set("lat", String(activeAddress!.latitude));
        params.set("lng", String(activeAddress!.longitude));
      } else if (selectedCity) {
        params.set("city", selectedCity);
      }
      if (!isAllCategory) {
        const targetCatId = activeSubcategory || activeCategory?.id;
        if (targetCatId) {
          params.set("vendor_category_id", targetCatId);
        }
      }
      if (minPrice !== null) {
        params.set("min_price", String(minPrice));
      }
      if (maxPrice !== null) {
        params.set("max_price", String(maxPrice));
      }
      if (selectedBrand) {
        params.set("brand", selectedBrand);
      }
      if (productSort !== "relevance") {
        params.set("sort", productSort);
      }
      if (vegOnly) {
        params.set("is_vegetarian", "true");
      }
      return api.get<Product[]>(`/products?${params.toString()}`);
    },
    enabled: (isAllCategory || !!activeCategory) && viewMode === "products",
    staleTime: 2 * 60 * 1000,
  });

  const { data: dailyLocationsRes } = useQuery({
    queryKey: ["nearbyDailyLocations", activeAddress?.latitude, activeAddress?.longitude],
    queryFn: () => getNearbyDailyLocations(activeAddress!.latitude!, activeAddress!.longitude!, 10),
    enabled: !!activeAddress?.latitude && !!activeAddress?.longitude,
  });

  const dailyLocations: DailyLocationWithDistance[] =
    (dailyLocationsRes?.data as DailyLocationWithDistance[]) || [];

  const vendors = useMemo(() => {
    const raw = Array.isArray(vendorsRes?.data) ? vendorsRes.data : [];
    const seen = new Set<string>();
    return raw.filter((v) => {
      if (!v?.id || seen.has(v.id)) return false;
      seen.add(v.id);
      if (v.status === "rejected" || v.status === "suspended") return false;
      const d = checkVendorDeliverability(v, activeAddress);
      return d.reason !== "DIFFERENT_CITY" && d.reason !== "OUT_OF_RADIUS";
    });
  }, [vendorsRes?.data, activeAddress]);

  const products = useMemo(() => {
    const raw = Array.isArray(productsRes?.data) ? productsRes.data : [];
    const seen = new Set<string>();
    return raw.filter((p) => {
      if (!p?.id || seen.has(p.id)) return false;
      seen.add(p.id);
      const d = checkProductDeliverability(p, activeAddress);
      return d.reason !== "DIFFERENT_CITY" && d.reason !== "OUT_OF_RADIUS";
    });
  }, [productsRes?.data, activeAddress]);

  const selectedSubcategoryObj = useMemo(
    () => (activeSubcategory ? categories.find((c) => c.id === activeSubcategory) || null : null),
    [categories, activeSubcategory],
  );
  const activeFilterCategoryLabel = selectedSubcategoryObj?.name ?? activeCategory?.name ?? null;
  const isElectronicsMode = useMemo(
    () =>
      isMobileOrElectronicsContext({
        categoryName: activeFilterCategoryLabel,
        categorySlug,
        activeBrand: selectedBrand,
        productNames: products.map((p) => p.name),
      }),
    [activeFilterCategoryLabel, categorySlug, selectedBrand, products],
  );
  const hasProductFilters =
    Boolean(selectedBrand) ||
    minPrice !== null ||
    maxPrice !== null ||
    productSort !== "relevance" ||
    vegOnly ||
    !isAllCategory ||
    Boolean(activeSubcategory);
  const productsTotalPages = productsRes?.pagination?.total_pages ?? 1;

  const resetCategoryProductsFilters = () => {
    setMinPrice(null);
    setMaxPrice(null);
    setSelectedBrand(null);
    setProductSort("relevance");
    setVegOnly(false);
    setActiveSubcategory(null);
    setProductsPage(1);
    if (!isAllCategory) {
      navigate({ to: "/categories/$categorySlug", params: { categorySlug: "all" } });
    }
  };

  if (loadingCats) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader title="Categories" back={false} />
        <main className="mx-auto max-w-6xl px-4 md:px-6 lg:px-8 pt-4 pb-28 md:pb-16">
          <div className="mt-10 text-center text-sm text-muted-foreground">
            Loading categories...
          </div>
        </main>
      </div>
    );
  }

  if (!isAllCategory && !activeCategory) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader title="Category not found" />
        <main className="mx-auto max-w-6xl px-4 md:px-6 lg:px-8 pt-4 pb-28 md:pb-16">
          <div className="mt-10 text-center text-sm text-muted-foreground">
            This category does not exist.
          </div>
        </main>
      </div>
    );
  }

  const isAllHighlighted = isAllCategory || (isShowingSubcategories && activeSubcategory === null);

  return (
    <div className="h-[100dvh] flex flex-col bg-background overflow-hidden">
      <AppHeader
        title={isAllCategory ? "All Categories" : activeCategory!.name}
        subtitle={
          viewMode === "vendors"
            ? `${vendors.length} shops near ${displayLocation}`
            : `${products.length} products near ${displayLocation}`
        }
        back={false}
      />


      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar */}
        <aside className="w-[85px] lg:w-[100px] shrink-0 bg-card border-r border-border overflow-y-auto no-scrollbar shadow-sm z-10">
          <div className="flex flex-col py-2">
            {isShowingSubcategories && (
              <Link
                to="/categories/$categorySlug"
                params={{ categorySlug: "all" }}
                onClick={() => setActiveSubcategory(null)}
                className="mx-2 mb-1 rounded-xl border border-border bg-muted/40 px-2 py-1.5 text-center text-[10px] font-bold text-primary hover:bg-muted transition-colors"
              >
                ← All Categories
              </Link>
            )}
            <button
              onClick={() => handleSidebarClick(null)}
              className={`relative flex flex-col items-center gap-1.5 p-3 text-center transition-colors ${
                isAllHighlighted
                  ? "text-foreground font-bold"
                  : "text-muted-foreground font-medium hover:bg-muted/30"
              }`}
            >
              <div className="h-[48px] w-[48px] shrink-0 rounded-2xl overflow-hidden bg-muted/30 flex items-center justify-center p-1">
                 <img src="https://images.unsplash.com/photo-1542838132-92c53300491e?w=100&h=100&fit=crop" alt="All" className="h-full w-full object-cover rounded-xl" />
              </div>
              <span className="text-[11px] leading-tight break-words hyphens-auto w-full">All</span>
              {isAllHighlighted && (
                <div className="absolute right-0 top-1/4 bottom-1/4 w-1.5 bg-emerald-700 rounded-l-full" />
              )}
            </button>

            {sidebarItems.map((c) => {
              const isActive =
                !isAllCategory &&
                (isShowingSubcategories ? activeSubcategory === c.id : c.id === activeCategory?.id);
              
              return (
                <button
                  key={c.id}
                  onClick={() => handleSidebarClick(c)}
                  className={`relative flex flex-col items-center gap-1.5 p-3 text-center transition-colors ${
                    isActive
                      ? "text-foreground font-bold"
                      : "text-muted-foreground font-medium hover:bg-muted/30"
                  }`}
                >
                  <div className="h-[48px] w-[48px] shrink-0 rounded-2xl overflow-hidden bg-muted/30 p-1 flex items-center justify-center text-xl">
                    {c.image_url ? (
                      <img src={c.image_url} alt={c.name} className="h-full w-full object-cover rounded-xl" />
                    ) : c.icon ? (
                      c.icon
                    ) : (
                      <Store className="h-5 w-5 text-muted-foreground" />
                    )}
                  </div>
                  <span className="text-[11px] leading-tight break-words hyphens-auto w-full">{c.name}</span>
                  {isActive && (
                    <div className="absolute right-0 top-1/4 bottom-1/4 w-1.5 bg-emerald-700 rounded-l-full" />
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Content Area */}
        <main className="flex-1 overflow-y-auto pb-28 md:pb-16 bg-muted/10 relative">
          {/* Toggle Header */}
          <div className="sticky top-0 z-30 bg-background/95 backdrop-blur-md border-b px-4 py-3 flex items-center justify-between">
            <div className="flex bg-muted rounded-full p-1 w-full max-w-xs mx-auto">
              <button
                onClick={() => setViewMode("vendors")}
                className={`flex-1 rounded-full text-xs font-bold py-1.5 transition-all ${
                  viewMode === "vendors" 
                    ? "bg-background text-foreground shadow-sm" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Vendors
              </button>
              <button
                onClick={() => setViewMode("products")}
                className={`flex-1 rounded-full text-xs font-bold py-1.5 transition-all ${
                  viewMode === "products" 
                    ? "bg-background text-foreground shadow-sm" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Products
              </button>
            </div>
          </div>

          <div className="p-3 lg:p-4 space-y-3">
            <div className="space-y-3 pb-1">
              {viewMode === "products" ? (
                <>
                  <FilterToolbar
                    minPrice={minPrice}
                    maxPrice={maxPrice}
                    onPriceRangeChange={(nextMin, nextMax) => {
                      setMinPrice(nextMin);
                      setMaxPrice(nextMax);
                      setProductsPage(1);
                    }}
                    showBrandFilter={isElectronicsMode}
                    brand={selectedBrand}
                    onBrandChange={(nextBrand) => {
                      setSelectedBrand(nextBrand);
                      setProductsPage(1);
                    }}
                    sort={productSort}
                    onSortChange={(next) => {
                      setProductSort(next);
                      setProductsPage(1);
                    }}
                    sortOptions={PRODUCT_SORT_OPTIONS}
                    vegOnly={vegOnly}
                    onVegOnlyChange={(next) => {
                      setVegOnly(next);
                      setProductsPage(1);
                    }}
                    isElectronicsMode={isElectronicsMode}
                    hasActiveFilters={hasProductFilters}
                    onClearAll={resetCategoryProductsFilters}
                  />
                  <ActiveFilterSummary
                    categoryName={activeFilterCategoryLabel}
                    onClearCategory={
                      activeFilterCategoryLabel
                        ? () => {
                            setActiveSubcategory(null);
                            setSelectedBrand(null);
                            setProductsPage(1);
                            if (!isAllCategory) {
                              navigate({
                                to: "/categories/$categorySlug",
                                params: { categorySlug: "all" },
                              });
                            }
                          }
                        : undefined
                    }
                    brand={selectedBrand}
                    onClearBrand={() => {
                      setSelectedBrand(null);
                      setProductsPage(1);
                    }}
                    minPrice={minPrice}
                    maxPrice={maxPrice}
                    onClearBudget={() => {
                      setMinPrice(null);
                      setMaxPrice(null);
                      setProductsPage(1);
                    }}
                    sortLabel={getSortOptionLabel(productSort)}
                    onClearSort={() => {
                      setProductSort("relevance");
                      setProductsPage(1);
                    }}
                    vegOnly={vegOnly}
                    onClearVegOnly={() => {
                      setVegOnly(false);
                      setProductsPage(1);
                    }}
                    onClearAll={resetCategoryProductsFilters}
                    resultCount={products.length}
                  />
                </>
              ) : (
                <>
                  <FilterToolbar
                    minPrice={minPrice}
                    maxPrice={maxPrice}
                    onPriceRangeChange={(nextMin, nextMax) => {
                      setMinPrice(nextMin);
                      setMaxPrice(nextMax);
                      setProductsPage(1);
                      if (nextMin !== null || nextMax !== null) {
                        setViewMode("products");
                      }
                    }}
                    showBrandFilter={isElectronicsMode}
                    brand={selectedBrand}
                    onBrandChange={(nextBrand) => {
                      setSelectedBrand(nextBrand);
                      setProductsPage(1);
                      if (nextBrand) {
                        setViewMode("products");
                      }
                    }}
                    sort={vendorSort}
                    onSortChange={setVendorSort}
                    sortOptions={VENDOR_SORT_OPTIONS}
                    openOnly={vendorOpenOnly}
                    onOpenOnlyChange={setVendorOpenOnly}
                    isElectronicsMode={isElectronicsMode}
                    hasActiveFilters={vendorSort !== "relevance" || vendorOpenOnly}
                    onClearAll={() => {
                      setVendorSort("relevance");
                      setVendorOpenOnly(false);
                    }}
                  />
                  {(vendorSort !== "relevance" || vendorOpenOnly) && (
                    <ActiveFilterSummary
                      sortLabel={getSortOptionLabel(vendorSort, VENDOR_SORT_OPTIONS)}
                      onClearSort={() => setVendorSort("relevance")}
                      openOnly={vendorOpenOnly}
                      onClearOpenOnly={() => setVendorOpenOnly(false)}
                      onClearAll={() => {
                        setVendorSort("relevance");
                        setVendorOpenOnly(false);
                      }}
                      itemLabel="vendors"
                      resultCount={vendors.length}
                    />
                  )}
                </>
              )}
            </div>
            {viewMode === "vendors" ? (
              loadingVendors ? (
                <div className="mt-10 text-center text-sm text-muted-foreground">Loading vendors...</div>
              ) : vendorsError ? (
                <div className="mt-10 text-center space-y-3">
                  <p className="text-sm text-destructive font-medium">Failed to load vendors.</p>
                  <button
                    type="button"
                    onClick={() => refetchVendors()}
                    className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground"
                  >
                    Try again
                  </button>
                </div>
              ) : vendors.length === 0 ? (
                <div className="mt-10 text-center">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-muted text-muted-foreground">
                    <Search className="h-6 w-6" />
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">No vendors found.</p>

                </div>
              ) : (
                <ul className="grid grid-cols-1 gap-3">
                  {vendors.map((v) => {
                    const profile: VendorProfile | undefined = v.profile;
                    const imageUrl = profile?.logo_url || v.logo_url || "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&h=600&fit=crop";
                    const isOpen = profile?.is_open || v.is_open || false;
                    return (
                      <li key={v.id}>
                        <Link to="/vendors/$vendorId" params={{ vendorId: v.id }} className="flex gap-3 p-3 rounded-2xl bg-card border shadow-sm hover:border-primary/40 transition-colors">
                          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-muted">
                            <img src={imageUrl} alt={v.business_name} loading="lazy" className="h-full w-full object-cover" />
                            {isOpen && (
                              <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-emerald-700 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                <span className="h-1 w-1 rounded-full bg-red-300 animate-pulse" /> LIVE
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="font-semibold text-sm truncate">{v.business_name}</h3>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {v.vendor_category?.name || profile?.category || v.category || "Local vendor"}
                            </p>
                            <div className="mt-2 flex items-center gap-3 text-[10px]">
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100/80 px-1.5 py-0.5 font-black text-amber-700">
                                <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                                {typeof profile?.rating === "number" && profile.rating > 0 ? profile.rating.toFixed(1) : "New"}
                              </span>
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : (
              loadingProducts ? (
                <div className="mt-10 text-center text-sm text-muted-foreground">Loading products...</div>
              ) : productsError ? (
                <div className="mt-10 text-center space-y-3">
                  <p className="text-sm text-destructive font-medium">Failed to load products.</p>
                  <button
                    type="button"
                    onClick={() => refetchProducts()}
                    className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground"
                  >
                    Try again
                  </button>
                </div>
              ) : products.length === 0 ? (
                <div className="mt-8 text-center space-y-3">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-muted text-muted-foreground">
                    <Search className="h-6 w-6" />
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">
                    No products found matching your active filters.
                  </p>
                  {(maxPrice !== null || !isAllCategory || activeSubcategory) && (
                    <button
                      type="button"
                      onClick={resetCategoryProductsFilters}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <X className="h-3.5 w-3.5" /> Clear Filters
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <ul className="grid grid-cols-2 gap-3">
                  {products.map((p) => {
                    const discountPercent = p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0;
                    const imageUrl = p.images?.[0]?.url || "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&h=600&fit=crop";
                    const outOfStock =
                      p.is_available === false ||
                      p.is_active === false ||
                      (typeof p.stock === "number" && p.stock <= 0) ||
                      (p.vendor as any)?.is_open === false;
                    return (
                      <li
                        key={p.id}
                        className={`border rounded-[20px] overflow-hidden flex flex-col shadow-sm relative transition-all ${
                          outOfStock
                            ? "bg-muted/40 grayscale contrast-90 brightness-95 opacity-85 select-none"
                            : "bg-card"
                        }`}
                      >
                        <Link to="/products/$productId" params={{ productId: p.id }} className="block">
                          {discountPercent > 0 && !outOfStock && (
                            <div className="absolute top-0 left-0 z-10 bg-blue-600 text-white text-[11px] font-bold px-2 py-1 rounded-br-lg shadow-sm">
                              {discountPercent}% OFF
                            </div>
                          )}
                          <div className="relative aspect-square w-full overflow-hidden bg-muted">
                            <img
                              src={imageUrl}
                              alt={p.name}
                              loading="lazy"
                              className={`h-full w-full object-cover transition-transform duration-300 ${
                                outOfStock ? "grayscale contrast-75 brightness-90" : "hover:scale-105"
                              }`}
                            />
                            {outOfStock && (
                              <div className="absolute inset-x-0 bottom-0 bg-zinc-950/85 text-white text-[9px] font-black uppercase text-center py-1 tracking-wider border-t border-white/10">
                                {(p.vendor as any)?.is_open === false ? "Store Closed" : "Out of Stock"}
                              </div>
                            )}
                          </div>
                        </Link>
                        <div className="p-3 pt-2 flex flex-col flex-1">
                          {Boolean((p as any).vendor?.estimated_delivery_time || (p as any).vendor?.delivery_configs?.estimated_delivery_time || (p as any).estimated_delivery_time || (p as any).eta) && (
                            <div className="text-[10px] text-amber-600 flex items-center gap-1 mb-1 font-bold tracking-tight">
                              <Clock className="h-3 w-3" /> {((p as any).vendor?.estimated_delivery_time || (p as any).vendor?.delivery_configs?.estimated_delivery_time || (p as any).estimated_delivery_time || (p as any).eta).toUpperCase()}
                            </div>
                          )}
                          <Link to="/products/$productId" params={{ productId: p.id }} className="block">
                            <h3 className={`font-semibold text-[13px] leading-tight line-clamp-2 mb-1 ${outOfStock ? "text-muted-foreground" : "text-foreground/90"}`}>{p.name}</h3>
                          </Link>
                          <p className="text-[11px] text-muted-foreground mb-3">{p.unit}</p>
                          <div className="mt-auto flex flex-col gap-1.5">
                            <div className="flex items-center justify-between">
                              <div className="flex flex-col">
                                <span className={`font-bold text-sm leading-none ${outOfStock ? "line-through text-muted-foreground" : ""}`}>₹{formatAmount(p.price)}</span>
                                {p.mrp > p.price && (
                                  <span className="text-[10px] text-muted-foreground line-through decoration-muted-foreground/50 leading-none mt-1">₹{formatAmount(p.mrp)}</span>
                                )}
                              </div>
                              {outOfStock ? (
                                <span className="text-[10px] font-bold text-muted-foreground bg-muted px-2.5 py-1 rounded-lg border">
                                  Sold
                                </span>
                              ) : (
                                <InlineCartButton product={p} />
                              )}
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                  {productsTotalPages > 1 && (
                    <div className="flex items-center justify-center gap-3 pt-4">
                      <button
                        type="button"
                        disabled={productsPage <= 1}
                        onClick={() => setProductsPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-4 py-2 text-xs font-bold disabled:opacity-40 hover:bg-muted"
                      >
                        <ChevronLeft className="h-4 w-4" /> Previous
                      </button>
                      <span className="text-xs font-bold text-muted-foreground">
                        Page {productsPage} of {productsTotalPages}
                      </span>
                      <button
                        type="button"
                        disabled={productsPage >= productsTotalPages}
                        onClick={() => setProductsPage((p) => p + 1)}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-4 py-2 text-xs font-bold disabled:opacity-40 hover:bg-muted"
                      >
                        Next <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </>
              )
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
