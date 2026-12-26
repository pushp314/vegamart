import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Search,
  X,
  Clock,
  TrendingUp,
  ShoppingBasket,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Logo } from "@/components/system/logo";
import { api } from "@/lib/api";
import type { Product, Vendor, Category } from "@/types";
import { AppHeader } from "@/components/layout/app-header";
import { ProductCard } from "@/components/marketplace/product-card";
import {
  ActiveFilterSummary,
  FilterToolbar,
  PRODUCT_SORT_OPTIONS,
  VisualCategoryFilter,
  getSortOptionLabel,
  isMobileOrElectronicsContext,
} from "@/components/marketplace/filters";
import { useLocation } from "@/hooks/use-location";
import {
  checkProductDeliverability,
  checkVendorDeliverability,
  hasValidCoordinates,
} from "@/lib/deliverability";

const TRENDING = [
  "Fresh Tomatoes",
  "Baby Spinach",
  "Masala Chai",
  "Fresh Vegetables",
  "Juice & Tea",
  "Fresh Fruits",
];

const RECENT_KEY = "lgv:recent-searches";
const PER_PAGE = 24;

function useRecent() {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem(RECENT_KEY) : null;
      if (raw) setRecent(JSON.parse(raw));
    } catch (err) {
      void err;
    }
  }, []);
  const push = (q: string) => {
    const term = q.trim();
    if (!term) return;
    setRecent((prev) => {
      const next = [term, ...prev.filter((p) => p.toLowerCase() !== term.toLowerCase())].slice(0, 8);
      try {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch (err) {
        void err;
      }
      return next;
    });
  };
  const clear = () => {
    setRecent([]);
    try {
      window.localStorage.removeItem(RECENT_KEY);
    } catch (err) {
      void err;
    }
  };
  const remove = (q: string) => {
    setRecent((prev) => {
      const next = prev.filter((p) => p !== q);
      try {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch (err) {
        void err;
      }
      return next;
    });
  };
  return { recent, push, clear, remove };
}

const VALID_PRODUCT_SORTS = new Set(PRODUCT_SORT_OPTIONS.map((o) => o.value));

export const Route = createFileRoute("/search")({
  head: () => ({
    meta: [
      { title: "Search — Vegamart" },
      {
        name: "description",
        content: "Search chai, sabzi, samosa, vendors and more across your neighbourhood.",
      },
      { property: "og:title", content: "Search — Vegamart" },
      { property: "og:description", content: "Find products, vendors and categories on Vegamart." },
    ],
  }),
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    q?: string;
    category?: string;
    min_price?: number;
    max_price?: number;
    brand?: string;
    sort?: string;
    veg_only?: boolean;
    page?: number;
  } => {
    const rawMin = search.min_price !== undefined ? Number(search.min_price) : NaN;
    const rawMax = search.max_price !== undefined ? Number(search.max_price) : NaN;
    const rawPage = search.page !== undefined ? Number(search.page) : NaN;
    const rawSort = typeof search.sort === "string" ? search.sort : undefined;
    const rawBrand = typeof search.brand === "string" ? search.brand.trim() : "";
    return {
      q: typeof search.q === "string" ? search.q : undefined,
      category: typeof search.category === "string" ? search.category : undefined,
      min_price: Number.isFinite(rawMin) && rawMin >= 0 ? Math.round(rawMin) : undefined,
      max_price: Number.isFinite(rawMax) && rawMax > 0 ? Math.round(rawMax) : undefined,
      brand: rawBrand || undefined,
      sort: rawSort && VALID_PRODUCT_SORTS.has(rawSort) ? rawSort : undefined,
      veg_only: search.veg_only === true || search.veg_only === "true" ? true : undefined,
      page: Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : undefined,
    };
  },
  component: SearchPage,
});

function SearchPage() {
  const navigate = useNavigate();
  const {
    q: initialQ,
    category,
    min_price: minPriceParam,
    max_price: maxPriceParam,
    brand: brandParam,
    sort: sortParam,
    veg_only: vegOnlyParam,
    page: pageParam,
  } = useSearch({ from: "/search" });
  const [q, setQ] = useState(initialQ || "");
  const [debounced, setDebounced] = useState((initialQ || "").trim());
  const inputRef = useRef<HTMLInputElement>(null);
  const { recent, push, clear, remove } = useRecent();
  const { selectedCity, activeAddress } = useLocation();

  const currentPage = pageParam ?? 1;
  const minPrice = minPriceParam ?? null;
  const maxPrice = maxPriceParam ?? null;
  const activeBrand = brandParam ?? null;
  const activeSort = sortParam ?? "relevance";
  const vegOnly = Boolean(vegOnlyParam);

  useEffect(() => {
    setQ(initialQ || "");
    setDebounced((initialQ || "").trim());
  }, [initialQ]);

  const setSearch = useCallback(
    (updates: {
      q?: string;
      category?: string;
      min_price?: number;
      max_price?: number;
      brand?: string;
      sort?: string;
      veg_only?: boolean;
      page?: number;
    }) => {
      navigate({
        to: "/search",
        search: (prev) => ({
          ...prev,
          ...updates,
        }),
        replace: true,
      });
    },
    [navigate],
  );

  const { data: cRes, isLoading: catsLoading } = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories"),
    staleTime: 5 * 60 * 1000,
  });
  const categories = useMemo(
    () => (cRes?.data || []).filter((c) => c.is_active !== false),
    [cRes?.data],
  );
  const topLevelCategories = useMemo(() => categories.filter((c) => !c.parent_id), [categories]);

  const activeCategory = useMemo(() => {
    const normalizedCat = category?.trim().toLowerCase();
    if (!normalizedCat || normalizedCat === "all") return null;
    return (
      categories.find(
        (c) =>
          c.name.trim().toLowerCase() === normalizedCat ||
          c.slug.trim().toLowerCase() === normalizedCat ||
          c.id === category,
      ) || null
    );
  }, [categories, category]);

  const hasCoords = hasValidCoordinates(activeAddress?.latitude, activeAddress?.longitude);
  const locationKey = hasCoords
    ? `${activeAddress?.latitude},${activeAddress?.longitude}`
    : selectedCity || "";

  useEffect(() => {
    const trimmed = q.trim();
    const timer = setTimeout(() => {
      setDebounced(trimmed);
      if ((initialQ || "").trim() !== trimmed) {
        setSearch({ q: trimmed || undefined, page: undefined });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [q, initialQ, setSearch]);

  const prevLocationKeyRef = useRef(locationKey);
  useEffect(() => {
    if (prevLocationKeyRef.current !== locationKey) {
      prevLocationKeyRef.current = locationKey;
      if (currentPage !== 1) {
        setSearch({ page: undefined });
      }
    }
  }, [locationKey, currentPage, setSearch]);

  const hasQuery = debounced.length > 0;
  const hasFilters =
    Boolean(activeCategory) ||
    Boolean(activeBrand) ||
    minPrice !== null ||
    maxPrice !== null ||
    activeSort !== "relevance" ||
    vegOnly;
  const hasActiveSearchOrFilter = hasQuery || hasFilters;

  const { data: pRes, isLoading: loadingProducts } = useQuery({
    queryKey: [
      "products",
      "search",
      debounced,
      activeCategory?.id || "all",
      minPrice ?? "any",
      maxPrice ?? "any",
      activeBrand || "all",
      activeSort,
      vegOnly ? "veg" : "all",
      locationKey,
      currentPage,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        per_page: String(PER_PAGE),
        page: String(currentPage),
      });
      if (debounced) params.set("q", debounced);
      if (activeCategory) params.set("vendor_category_id", activeCategory.id);
      if (minPrice !== null) params.set("min_price", String(minPrice));
      if (maxPrice !== null) params.set("max_price", String(maxPrice));
      if (activeBrand) params.set("brand", activeBrand);
      if (activeSort !== "relevance") params.set("sort", activeSort);
      if (vegOnly) params.set("is_vegetarian", "true");
      if (hasCoords) {
        params.set("lat", String(activeAddress!.latitude));
        params.set("lng", String(activeAddress!.longitude));
      } else if (selectedCity) {
        params.set("city", selectedCity);
      }
      return api.get<Product[]>(`/products?${params.toString()}`);
    },
    enabled: hasActiveSearchOrFilter,
  });

  const { data: vRes } = useQuery({
    queryKey: ["vendors", locationKey],
    queryFn: () => {
      const params = new URLSearchParams({ per_page: "100" });
      if (hasCoords) {
        params.set("lat", String(activeAddress!.latitude));
        params.set("lng", String(activeAddress!.longitude));
      } else if (selectedCity) {
        params.set("city", selectedCity);
      }
      return api.get<Vendor[]>(`/vendors?${params.toString()}`);
    },
  });

  const products = useMemo(() => {
    const raw = Array.isArray(pRes?.data) ? pRes.data : [];
    const seen = new Set<string>();
    return raw.filter((p) => {
      if (!p?.id || seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [pRes?.data]);

  const vendors = vRes?.data || [];

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 100);
    return () => clearTimeout(t);
  }, []);

  const productResults = useMemo(() => {
    if (!hasActiveSearchOrFilter) return [];
    return products.filter((p: any) => {
      const d = checkProductDeliverability(p, activeAddress);
      return d.reason !== "DIFFERENT_CITY" && d.reason !== "OUT_OF_RADIUS";
    });
  }, [hasActiveSearchOrFilter, products, activeAddress]);

  const pagination = pRes?.pagination;
  const totalPages = pagination?.total_pages ?? 1;
  const totalProducts = pagination?.total ?? productResults.length;

  const vendorResults = useMemo(() => {
    if (!hasQuery) return [];
    const qLower = debounced.toLowerCase();
    return vendors
      .filter((v) => {
        const nameMatch = v.business_name?.toLowerCase().includes(qLower) || false;
        if (!nameMatch) return false;
        if (activeCategory) {
          const catIdMatch = v.category_id === activeCategory.id;
          const catNameMatch =
            (v.category || v.profile?.category || "").trim().toLowerCase() ===
            activeCategory.name.trim().toLowerCase();
          if (!catIdMatch && !catNameMatch) return false;
        }
        const d = checkVendorDeliverability(v, activeAddress);
        return d.reason !== "DIFFERENT_CITY" && d.reason !== "OUT_OF_RADIUS";
      })
      .sort((a, b) => Number(Boolean(b.is_sponsored)) - Number(Boolean(a.is_sponsored)))
      .slice(0, 6);
  }, [hasQuery, debounced, vendors, activeCategory, activeAddress]);

  const categoryResults = useMemo(() => {
    if (!hasQuery || activeCategory) return [];
    const qLower = debounced.toLowerCase();
    return categories.filter((c) => c.name.toLowerCase().includes(qLower)).slice(0, 6);
  }, [hasQuery, debounced, categories, activeCategory]);

  const hasResults =
    productResults.length + vendorResults.length + categoryResults.length > 0;

  const submit = (term: string) => {
    const t = term.trim();
    if (!t) return;
    push(t);
    setQ(t);
    setDebounced(t);
    setSearch({ q: t, page: undefined });
  };

  const isElectronicsMode = useMemo(
    () =>
      isMobileOrElectronicsContext({
        categoryName: activeCategory?.name,
        categorySlug: activeCategory?.slug,
        searchQuery: debounced,
        activeBrand,
        productNames: productResults.map((p) => p.name),
      }),
    [activeCategory?.name, activeCategory?.slug, debounced, activeBrand, productResults],
  );

  const resetAllFilters = () => {
    setQ("");
    setDebounced("");
    setSearch({
      q: undefined,
      category: undefined,
      min_price: undefined,
      max_price: undefined,
      brand: undefined,
      sort: undefined,
      veg_only: undefined,
      page: undefined,
    });
  };

  const handleVendorClick = (vendorId: string) => {
    navigate({ to: "/vendors/$vendorId", params: { vendorId } });
  };

  const handleCategoryPick = (categoryName: string) => {
    setSearch({ category: categoryName, page: undefined });
  };

  return (
    <div className="min-h-screen bg-background pb-28 md:pb-16">
      <AppHeader title="Search" subtitle="Find products, vendors & categories" />

      <main className="mx-auto max-w-6xl px-4 md:px-6 lg:px-8 pt-4 md:pt-8 space-y-5">
        {/* Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(q);
          }}
          className="relative"
        >
          <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search chai, sabzi, samosa, vendors…"
            className="h-14 w-full rounded-2xl bg-card border pl-12 pr-14 text-base font-medium outline-none focus:ring-2 focus:ring-primary/40 shadow-sm"
          />
          {q && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                setDebounced("");
                setSearch({ q: undefined, page: undefined });
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 grid h-10 w-10 place-items-center rounded-full hover:bg-muted"
            >
              <X className="h-5 w-5 text-muted-foreground" />
            </button>
          )}
        </form>

        {/* Visual Categories & Filter Toolbar */}
        <VisualCategoryFilter
          title="Categories"
          items={topLevelCategories}
          selectedId={activeCategory?.id ?? null}
          onSelect={(_, item) => {
            const nextElectronics = item
              ? isMobileOrElectronicsContext({ categoryName: item.name, categorySlug: item.slug })
              : false;
            setSearch({
              category: item ? item.name : undefined,
              brand: nextElectronics ? activeBrand ?? undefined : undefined,
              veg_only: nextElectronics ? undefined : vegOnly ? true : undefined,
              page: undefined,
            });
          }}
          seeAllLabel="See All"
          seeAllTo="/categories/$categorySlug"
          seeAllParams={{ categorySlug: "all" }}
          allLabel="All Products"
          isLoading={catsLoading}
        />

        <FilterToolbar
          minPrice={minPrice}
          maxPrice={maxPrice}
          onPriceRangeChange={(nextMin, nextMax) =>
            setSearch({
              min_price: nextMin ?? undefined,
              max_price: nextMax ?? undefined,
              page: undefined,
            })
          }
          showBrandFilter={isElectronicsMode}
          brand={activeBrand}
          onBrandChange={(nextBrand) =>
            setSearch({ brand: nextBrand ?? undefined, page: undefined })
          }
          sort={activeSort}
          onSortChange={(next) =>
            setSearch({ sort: next === "relevance" ? undefined : next, page: undefined })
          }
          vegOnly={vegOnly}
          onVegOnlyChange={(next) =>
            setSearch({ veg_only: next ? true : undefined, page: undefined })
          }
          isElectronicsMode={isElectronicsMode}
          hasActiveFilters={hasActiveSearchOrFilter}
          onClearAll={resetAllFilters}
        />

        <ActiveFilterSummary
          categoryName={activeCategory?.name}
          onClearCategory={() =>
            setSearch({ category: undefined, brand: undefined, page: undefined })
          }
          brand={activeBrand}
          onClearBrand={() => setSearch({ brand: undefined, page: undefined })}
          minPrice={minPrice}
          maxPrice={maxPrice}
          onClearBudget={() =>
            setSearch({ min_price: undefined, max_price: undefined, page: undefined })
          }
          sortLabel={getSortOptionLabel(activeSort)}
          onClearSort={() => setSearch({ sort: undefined, page: undefined })}
          vegOnly={vegOnly}
          onClearVegOnly={() => setSearch({ veg_only: undefined, page: undefined })}
          searchQuery={debounced}
          onClearSearch={() => {
            setQ("");
            setDebounced("");
            setSearch({ q: undefined, page: undefined });
          }}
          onClearAll={resetAllFilters}
          resultCount={hasActiveSearchOrFilter ? totalProducts : undefined}
        />

        {/* Active Search / Filter Results */}
        {hasActiveSearchOrFilter && (
          <div className="space-y-6">
            {loadingProducts ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="rounded-2xl border bg-card p-3 shadow-soft animate-pulse">
                    <div className="aspect-square rounded-xl bg-muted" />
                    <div className="mt-3 h-3.5 w-3/4 rounded-full bg-muted" />
                    <div className="mt-2 h-3 w-1/2 rounded-full bg-muted" />
                    <div className="mt-3 flex items-center justify-between">
                      <div className="h-4 w-12 rounded-full bg-muted" />
                      <div className="h-8 w-16 rounded-lg bg-muted" />
                    </div>
                  </div>
                ))}
              </div>
            ) : hasResults ? (
              <>
                {productResults.length > 0 && (
                  <section>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-bold text-foreground">Products</h3>
                      <span className="text-xs text-muted-foreground">
                        {totalProducts} found
                      </span>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
                      {productResults.map((product: Product) => (
                        <div key={product.id}>
                          <ProductCard product={product} />
                        </div>
                      ))}
                    </div>

                    {totalPages > 1 && (
                      <div className="flex items-center justify-center gap-3 pt-6">
                        <button
                          type="button"
                          disabled={currentPage <= 1}
                          onClick={() => setSearch({ page: currentPage - 1 })}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-4 py-2 text-xs font-bold disabled:opacity-40 hover:bg-muted"
                        >
                          <ChevronLeft className="h-4 w-4" /> Previous
                        </button>
                        <span className="text-xs font-bold text-muted-foreground">
                          Page {currentPage} of {totalPages}
                        </span>
                        <button
                          type="button"
                          disabled={currentPage >= totalPages}
                          onClick={() => setSearch({ page: currentPage + 1 })}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-4 py-2 text-xs font-bold disabled:opacity-40 hover:bg-muted"
                        >
                          Next <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </section>
                )}

                {vendorResults.length > 0 && (
                  <section>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-bold text-foreground">Vendors</h3>
                      <span className="text-xs text-muted-foreground">
                        {vendorResults.length} found
                      </span>
                    </div>
                    <div className="space-y-3">
                      {vendorResults.map((vendor) => (
                        <div
                          key={vendor.id}
                          onClick={() => handleVendorClick(vendor.id)}
                          className="flex items-center gap-4 p-4 rounded-2xl bg-card border hover:border-primary/40 transition-colors cursor-pointer"
                        >
                          <div className="h-12 w-12 rounded-full bg-muted overflow-hidden shrink-0 border border-border">
                            {vendor.logo_url || vendor.profile?.logo_url ? (
                              <img
                                src={vendor.logo_url || vendor.profile?.logo_url}
                                alt={vendor.business_name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-muted p-1.5">
                                <Logo className="w-full h-full object-contain" />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <h4 className="font-semibold text-sm truncate">
                                {vendor.business_name}
                              </h4>
                              {vendor.is_sponsored && (
                                <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-600 border border-amber-500/30 rounded-full flex items-center gap-1">
                                  <Sparkles className="h-2.5 w-2.5" /> Promoted
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground truncate">
                              {vendor.profile?.description || "Local vendor"}
                            </p>
                          </div>
                          <ArrowRight className="h-5 w-5 text-muted-foreground" />
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {categoryResults.length > 0 && (
                  <section>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-bold text-foreground">Categories</h3>
                      <span className="text-xs text-muted-foreground">
                        {categoryResults.length} found
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {categoryResults.map((categoryItem) => (
                        <button
                          key={categoryItem.id}
                          type="button"
                          onClick={() => handleCategoryPick(categoryItem.name)}
                          className="flex items-center gap-2 px-4 py-2 rounded-full bg-card border hover:border-primary/40 transition-colors"
                        >
                          {categoryItem.image_url ? (
                            <img
                              src={categoryItem.image_url}
                              alt={categoryItem.name}
                              className="h-6 w-6 rounded-full object-cover"
                            />
                          ) : (
                            <ShoppingBasket className="h-5 w-5 text-muted-foreground" />
                          )}
                          <span className="text-sm font-medium">{categoryItem.name}</span>
                          <ArrowRight className="h-4 w-4 text-muted-foreground" />
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed bg-card/50 p-12 text-center">
                <div className="grid h-16 w-16 place-items-center rounded-full bg-muted text-muted-foreground">
                  <Search className="h-8 w-8" />
                </div>
                <p className="mt-4 text-base font-semibold">No results match your filters</p>
                <p className="mt-2 max-w-sm text-sm text-muted-foreground">
                  Try different keywords, increase your budget, or clear your category filter.
                </p>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-500"
                >
                  <X className="h-3.5 w-3.5" /> Reset Filters
                </button>
              </div>
            )}
          </div>
        )}

        {/* Default State - No Query & No Active Filters */}
        {!hasActiveSearchOrFilter && (
          <div className="space-y-8 pt-1">
            {recent.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Clock className="h-4 w-4" />
                    Recent searches
                  </h3>
                  <button
                    type="button"
                    onClick={clear}
                    className="text-xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    Clear all
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {recent.map((term) => (
                    <div
                      key={term}
                      className="group flex items-center gap-2 px-4 py-2 rounded-full bg-card border hover:border-primary/40 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => submit(term)}
                        className="text-sm text-left flex-1"
                      >
                        {term}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(term);
                        }}
                        className="opacity-0 group-hover:opacity-100 h-5 w-5 grid place-items-center rounded-full hover:bg-muted"
                        aria-label={`Remove ${term} from recent searches`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2 mb-4">
                <TrendingUp className="h-4 w-4" />
                Trending now
              </h3>
              <div className="flex flex-wrap gap-2">
                {TRENDING.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => submit(term)}
                    className="flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span className="text-sm font-medium">{term}</span>
                  </button>
                ))}
              </div>
            </section>

            <section>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2 mb-4">
                <ShoppingBasket className="h-4 w-4" />
                Browse categories
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {categories.slice(0, 8).map((categoryItem) => (
                  <button
                    key={categoryItem.id}
                    type="button"
                    onClick={() => handleCategoryPick(categoryItem.name)}
                    className="flex flex-col items-center gap-2 p-4 rounded-2xl bg-card border hover:border-primary/40 transition-colors"
                  >
                    <div className="h-12 w-12 rounded-full bg-muted overflow-hidden">
                      {categoryItem.image_url ? (
                        <img
                          src={categoryItem.image_url}
                          alt={categoryItem.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ShoppingBasket className="h-6 w-6 text-muted-foreground" />
                        </div>
                      )}
                    </div>
                    <span className="text-xs font-medium text-center">{categoryItem.name}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
