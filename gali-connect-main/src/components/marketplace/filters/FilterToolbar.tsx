import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, LayoutGrid, SlidersHorizontal, X } from "lucide-react";
import { BudgetFilter } from "./BudgetFilter";
import { BrandFilter, BrandQuickChips, type BrandOption } from "./BrandFilter";
import {
  PRODUCT_SORT_OPTIONS,
  SortFilter,
  type SortOptionItem,
} from "./SortFilter";

export interface FilterCategoryOption {
  id: string;
  name: string;
}

export interface FilterToolbarProps {
  categories?: readonly FilterCategoryOption[];
  selectedCategoryId?: string | null;
  onCategoryChange?: (categoryId: string | null) => void;
  minPrice?: number | null;
  maxPrice: number | null;
  onPriceRangeChange: (min: number | null, max: number | null) => void;
  showBrandFilter?: boolean;
  brand?: string | null;
  onBrandChange?: (nextBrand: string | null) => void;
  brandOptions?: readonly BrandOption[];
  sort: string;
  onSortChange: (nextSort: string) => void;
  sortOptions?: readonly SortOptionItem[];
  vegOnly?: boolean;
  onVegOnlyChange?: (next: boolean) => void;
  openOnly?: boolean;
  onOpenOnlyChange?: (next: boolean) => void;
  isElectronicsMode?: boolean;
  hasActiveFilters?: boolean;
  onClearAll?: () => void;
  className?: string;
}

export function FilterToolbar({
  categories,
  selectedCategoryId = null,
  onCategoryChange,
  minPrice = null,
  maxPrice,
  onPriceRangeChange,
  showBrandFilter = false,
  brand = null,
  onBrandChange,
  brandOptions,
  sort,
  onSortChange,
  sortOptions = PRODUCT_SORT_OPTIONS,
  vegOnly = false,
  onVegOnlyChange,
  openOnly = false,
  onOpenOnlyChange,
  isElectronicsMode = false,
  hasActiveFilters = false,
  onClearAll,
  className = "",
}: FilterToolbarProps) {
  const [catOpen, setCatOpen] = useState(false);
  const catRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!catOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (catRef.current && !catRef.current.contains(e.target as Node)) {
        setCatOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCatOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [catOpen]);

  const activeCategoryLabel = selectedCategoryId
    ? categories?.find((c) => c.id === selectedCategoryId)?.name ?? null
    : null;

  return (
    <div className={`relative z-20 space-y-2.5 ${className}`}>
      <div className="relative z-20 flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar rounded-2xl border border-border/80 bg-card p-2 shadow-xs sm:flex-wrap sm:overflow-visible sm:p-2.5">
        <span className="hidden sm:inline-flex shrink-0 items-center gap-1.5 pl-1 pr-1.5 text-xs font-bold text-muted-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-600" />
          Filters
        </span>

        {categories && categories.length > 0 && onCategoryChange && (
          <div ref={catRef} className="relative inline-block shrink-0">
            <button
              type="button"
              onClick={() => setCatOpen((prev) => !prev)}
              aria-expanded={catOpen}
              aria-haspopup="listbox"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition-all whitespace-nowrap ${
                selectedCategoryId
                  ? "border-emerald-600 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300"
                  : "border-border bg-card text-foreground hover:border-emerald-500/60"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>{activeCategoryLabel ? activeCategoryLabel : "All Categories"}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${catOpen ? "rotate-180" : ""}`}
              />
            </button>

            {catOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px] sm:hidden"
                  onClick={() => setCatOpen(false)}
                />
                <div
                  role="listbox"
                  aria-label="Filter by category"
                  className="fixed inset-x-3 bottom-20 z-50 rounded-2xl border border-border bg-popover p-2 shadow-xl sm:absolute sm:inset-auto sm:left-0 sm:top-full sm:mt-2 sm:w-60 sm:z-50"
                >
                  <div className="mb-1 flex items-center justify-between px-2 py-1 sm:hidden">
                    <span className="text-xs font-bold text-foreground">Category</span>
                    <button
                      type="button"
                      onClick={() => setCatOpen(false)}
                      aria-label="Close category menu"
                      className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-0.5 pr-1">
                    <button
                      type="button"
                      role="option"
                      aria-selected={!selectedCategoryId}
                      onClick={() => {
                        onCategoryChange(null);
                        setCatOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                        !selectedCategoryId
                          ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"
                          : "text-foreground hover:bg-muted"
                      }`}
                    >
                      <span>All Categories</span>
                      {!selectedCategoryId && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                    </button>
                    {categories.map((cat) => {
                      const selected = selectedCategoryId === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            onCategoryChange(selected ? null : cat.id);
                            setCatOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                            selected
                              ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"
                              : "text-foreground hover:bg-muted"
                          }`}
                        >
                          <span className="truncate">{cat.name}</span>
                          {selected && <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {showBrandFilter && onBrandChange && (
          <BrandFilter
            brand={brand}
            onChange={onBrandChange}
            options={brandOptions}
            className="shrink-0"
          />
        )}

        <BudgetFilter
          minPrice={minPrice}
          maxPrice={maxPrice}
          onRangeChange={onPriceRangeChange}
          isElectronicsMode={isElectronicsMode}
          className="shrink-0"
        />

        <SortFilter
          sort={sort}
          onSortChange={onSortChange}
          options={sortOptions}
          vegOnly={vegOnly}
          onVegOnlyChange={onVegOnlyChange}
          hideVegToggle={isElectronicsMode}
          openOnly={openOnly}
          onOpenOnlyChange={onOpenOnlyChange}
          className="shrink-0"
        />

        {hasActiveFilters && onClearAll && (
          <button
            type="button"
            onClick={onClearAll}
            className="ml-auto shrink-0 inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600/10 transition-colors whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" /> Reset
          </button>
        )}
      </div>

      {showBrandFilter && onBrandChange && (
        <BrandQuickChips
          brand={brand}
          onChange={onBrandChange}
          options={brandOptions}
        />
      )}
    </div>
  );
}
