import {
  createFileRoute,
  useNavigate,
  useSearch,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import { useMemo, useState, useEffect, useCallback } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { AppHeader } from "@/components/layout/app-header";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useLocation } from "@/hooks/use-location";
import { checkProductDeliverability, hasValidCoordinates } from "@/lib/deliverability";
import type { Category, Product, ProductImage } from "@/types";
import { ProductCard } from "@/components/marketplace/product-card";
import {
  ActiveFilterSummary,
  FilterToolbar,
  PRODUCT_SORT_OPTIONS,
  VisualCategoryFilter,
  getSortOptionLabel,
  isMobileOrElectronicsContext,
} from "@/components/marketplace/filters";

type ProductRow = {
  id: string;
  vendor_id: string;
  category_id: string;
  name: string;
  slug: string;
  price: number;
  mrp: number;
  unit: string;
  rating: number;
  review_count: number;
  is_active: boolean;
  is_featured: boolean;
  images?: ProductImage[];
  vendor?: {
    id: string;
    business_name: string;
    logo_url?: string | null;
    is_sponsored?: boolean;
    city?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    delivery_radius_km?: number | null;
    profile?: {
      logo_url?: string | null;
      city?: string | null;
    };
  };
};

const PER_PAGE = 24;

const VALID_PRODUCT_SORTS = new Set(PRODUCT_SORT_OPTIONS.map((o) => o.value));

export const Route = createFileRoute("/products")({
  head: () => ({ meta: [{ title: "Products — Vegamart" }] }),
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    category?: string;
    q?: string;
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
      category: typeof search.category === "string" ? search.category : undefined,
      q: typeof search.q === "string" ? search.q : undefined,
      min_price: Number.isFinite(rawMin) && rawMin >= 0 ? Math.round(rawMin) : undefined,
      max_price: Number.isFinite(rawMax) && rawMax > 0 ? Math.round(rawMax) : undefined,
      brand: rawBrand || undefined,
      sort: rawSort && VALID_PRODUCT_SORTS.has(rawSort) ? rawSort : undefined,
      veg_only: search.veg_only === true || search.veg_only === "true" ? true : undefined,
      page: Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : undefined,
    };
  },
  component: ProductsPage,
});

function ProductsPage() {
  const navigate = useNavigate();
  const {
    category,
    q,
    min_price: minPriceParam,
    max_price: maxPriceParam,
    brand: brandParam,
    sort: sortParam,
    veg_only: vegOnlyParam,
    page: pageParam,
  } = useSearch({ from: "/products" });
  const [input, setInput] = useState(q || "");
  const rawPathname = useRouterState({ select: (s) => s.location.pathname });
  const pathname =
    rawPathname === "/app"
      ? "/"
      : rawPathname.startsWith("/app/")
        ? rawPathname.slice(4)
        : rawPathname;
  const { selectedCity, activeAddress } = useLocation();
  const currentPage = pageParam ?? 1;
  const minPrice = minPriceParam ?? null;
  const maxPrice = maxPriceParam ?? null;
  const activeBrand = brandParam ?? null;
  const activeSort = sortParam ?? "relevance";
  const vegOnly = Boolean(vegOnlyParam);

  useEffect(() => {
    setInput(q || "");
  }, [q]);

  const setSearch = useCallback(
    (updates: {
      category?: string;
      q?: string;
      min_price?: number;
      max_price?: number;
      brand?: string;
      sort?: string;
      veg_only?: boolean;
      page?: number;
    }) => {
      navigate({
        to: "/products",
        search: (prev) => ({
          ...prev,
          ...updates,
        }),
        replace: true,
      });
    },
    [navigate],
  );

  useEffect(() => {
    const trimmed = input.trim();
    const timer = setTimeout(() => {
      if ((q || "") !== trimmed) {
        setSearch({ q: trimmed || undefined, page: undefined });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [input, q, setSearch]);

  const { data: catsRes, isLoading: catsLoading } = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories"),
    staleTime: 5 * 60 * 1000,
  });
  const categories = useMemo(
    () => (catsRes?.data || []).filter((c) => c.is_active !== false),
    [catsRes?.data],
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
  const { data: productsRes, isLoading } = useQuery({
    queryKey: [
      "products",
      "gallery",
      activeCategory?.id || "all",
      q || "",
      minPrice ?? "any",
      maxPrice ?? "any",
      activeBrand || "all",
      activeSort,
      vegOnly ? "veg" : "all",
      hasCoords ? `${activeAddress?.latitude},${activeAddress?.longitude}` : selectedCity || "",
      currentPage,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        per_page: String(PER_PAGE),
        page: String(currentPage),
      });
      if (hasCoords) {
        params.set("lat", String(activeAddress!.latitude));
        params.set("lng", String(activeAddress!.longitude));
      } else if (selectedCity) {
        params.set("city", selectedCity);
      }
      if (activeCategory) params.set("vendor_category_id", activeCategory.id);
      if (minPrice !== null) params.set("min_price", String(minPrice));
      if (maxPrice !== null) params.set("max_price", String(maxPrice));
      if (activeBrand) params.set("brand", activeBrand);
      if (activeSort !== "relevance") params.set("sort", activeSort);
      if (vegOnly) params.set("is_vegetarian", "true");
      if (q) params.set("q", q);
      return api.get<ProductRow[]>(`/products?${params.toString()}`);
    },
    staleTime: 2 * 60 * 1000,
  });

  const products = useMemo(() => {
    const data = Array.isArray(productsRes?.data) ? productsRes.data : [];
    const seen = new Set<string>();
    return data.filter((p) => {
      if (!p?.id || seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [productsRes?.data]);

  const filtered = useMemo(() => {
    const rows = products.filter((p) => {
      const d = checkProductDeliverability(p, activeAddress);
      return d.reason !== "DIFFERENT_CITY" && d.reason !== "OUT_OF_RADIUS";
    });
    if (activeSort !== "relevance") {
      return rows;
    }
    return [...rows].sort(
      (a, b) => Number(b.vendor?.is_sponsored) - Number(a.vendor?.is_sponsored),
    );
  }, [products, activeAddress, activeSort]);

  const pagination = productsRes?.pagination;
  const totalPages = pagination?.total_pages ?? 1;
  const totalCount = pagination?.total ?? filtered.length;

  const isElectronicsMode = useMemo(
    () =>
      isMobileOrElectronicsContext({
        categoryName: activeCategory?.name,
        categorySlug: activeCategory?.slug,
        searchQuery: q,
        activeBrand,
        productNames: products.map((p) => p.name),
      }),
    [activeCategory?.name, activeCategory?.slug, q, activeBrand, products],
  );

  const hasActiveFilters =
    Boolean(activeCategory) ||
    Boolean(activeBrand) ||
    minPrice !== null ||
    maxPrice !== null ||
    activeSort !== "relevance" ||
    vegOnly ||
    Boolean(q);

  const resetAllFilters = () => {
    setInput("");
    setSearch({
      category: undefined,
      q: undefined,
      min_price: undefined,
      max_price: undefined,
      brand: undefined,
      sort: undefined,
      veg_only: undefined,
      page: undefined,
    });
  };

  if (pathname !== "/products" && pathname.startsWith("/products/")) {
    return <Outlet />;
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader
        title={activeCategory?.name || (q ? `Search: "${q}"` : "All products")}
        subtitle={`${totalCount} product${totalCount === 1 ? "" : "s"}`}
      />
      <main className="mx-auto max-w-6xl px-4 md:px-6 lg:px-8 pt-4 md:pt-8 pb-28 md:pb-16 space-y-5">
        {/* Search — filters by product or vendor */}
        <div className="flex items-center gap-3 rounded-full bg-card border h-12 px-4 shadow-sm">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search by product or keyword…"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {input && (
            <button
              aria-label="Clear search"
              onClick={() => {
                setInput("");
                setSearch({ q: undefined, page: undefined });
              }}
              className="grid h-7 w-7 place-items-center rounded-full hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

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
          hasActiveFilters={hasActiveFilters}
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
          searchQuery={q}
          onClearSearch={() => {
            setInput("");
            setSearch({ q: undefined, page: undefined });
          }}
          onClearAll={resetAllFilters}
          resultCount={filtered.length}
        />

        {/* Product grid */}
        {isLoading ? (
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
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed bg-card/50 p-12 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-full bg-muted text-muted-foreground">
              <X className="h-6 w-6" />
            </div>
            <p className="mt-4 text-sm font-semibold">No products match your filters</p>
            <p className="mt-1 max-w-xs text-xs text-muted-foreground">
              Try clearing your budget limit, keyword, or switching categories.
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-500"
            >
              <X className="h-3.5 w-3.5" /> Reset Filters
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
              {filtered.map((row) => (
                <ProductCard key={row.id} product={row as Product} hideAddToCart={true} />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-4">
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
          </>
        )}
      </main>
    </div>
  );
}
