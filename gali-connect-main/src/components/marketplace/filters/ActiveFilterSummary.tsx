import { X } from "lucide-react";
import { formatPriceRangeLabel } from "./BudgetFilter";
import { getBrandOptionLabel } from "./BrandFilter";

export interface ActiveFilterSummaryProps {
  categoryName?: string | null;
  onClearCategory?: () => void;
  brand?: string | null;
  onClearBrand?: () => void;
  minPrice?: number | null;
  maxPrice?: number | null;
  onClearBudget?: () => void;
  sortLabel?: string | null;
  onClearSort?: () => void;
  vegOnly?: boolean;
  onClearVegOnly?: () => void;
  openOnly?: boolean;
  onClearOpenOnly?: () => void;
  searchQuery?: string | null;
  onClearSearch?: () => void;
  onClearAll?: () => void;
  resultCount?: number;
  itemLabel?: string;
  className?: string;
}

export function ActiveFilterSummary({
  categoryName,
  onClearCategory,
  brand,
  onClearBrand,
  minPrice,
  maxPrice,
  onClearBudget,
  sortLabel,
  onClearSort,
  vegOnly,
  onClearVegOnly,
  openOnly,
  onClearOpenOnly,
  searchQuery,
  onClearSearch,
  onClearAll,
  resultCount,
  itemLabel = "products",
  className = "",
}: ActiveFilterSummaryProps) {
  const trimmedQuery = searchQuery?.trim() || "";
  const brandLabel = getBrandOptionLabel(brand);
  const priceLabel = formatPriceRangeLabel(minPrice, maxPrice);
  const hasCategory = Boolean(categoryName);
  const hasBrand = Boolean(brandLabel);
  const hasBudget = Boolean(priceLabel);
  const hasSort = Boolean(sortLabel);
  const hasVegOnly = Boolean(vegOnly);
  const hasOpenOnly = Boolean(openOnly);
  const hasSearch = Boolean(trimmedQuery);
  const hasAnyFilter =
    hasCategory || hasBrand || hasBudget || hasSort || hasVegOnly || hasOpenOnly || hasSearch;

  if (!hasAnyFilter && resultCount === undefined) {
    return null;
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/80 bg-muted/40 px-3.5 py-2.5 ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {resultCount !== undefined && (
          <span className="text-xs font-semibold text-muted-foreground mr-1">
            Showing <span className="font-bold text-foreground">{resultCount}</span>{" "}
            {resultCount === 1 ? itemLabel.replace(/s$/, "") : itemLabel}
          </span>
        )}

        {hasCategory && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 border border-emerald-600/30 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-bold">
            Category: {categoryName}
            {onClearCategory && (
              <button
                type="button"
                onClick={onClearCategory}
                aria-label={`Remove category filter ${categoryName}`}
                className="rounded-full p-0.5 hover:bg-emerald-600/20"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        )}

        {hasBrand && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 border border-emerald-600/30 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-bold">
            Brand: {brandLabel}
            {onClearBrand && (
              <button
                type="button"
                onClick={onClearBrand}
                aria-label={`Remove brand filter ${brandLabel}`}
                className="rounded-full p-0.5 hover:bg-emerald-600/20"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        )}

        {hasBudget && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 border border-emerald-600/30 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-bold">
            Price: {priceLabel}
            {onClearBudget && (
              <button
                type="button"
                onClick={onClearBudget}
                aria-label="Remove price range filter"
                className="rounded-full p-0.5 hover:bg-emerald-600/20"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        )}

        {hasSort && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 border border-emerald-600/30 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-bold">
            Sort: {sortLabel}
            {onClearSort && (
              <button
                type="button"
                onClick={onClearSort}
                aria-label="Reset sort order"
                className="rounded-full p-0.5 hover:bg-emerald-600/20"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        )}

        {hasVegOnly && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 border border-emerald-600/30 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-bold">
            Veg Only
            {onClearVegOnly && (
              <button
                type="button"
                onClick={onClearVegOnly}
                aria-label="Remove Veg Only filter"
                className="rounded-full p-0.5 hover:bg-emerald-600/20"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        )}

        {hasOpenOnly && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 border border-emerald-600/30 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-bold">
            Open Now
            {onClearOpenOnly && (
              <button
                type="button"
                onClick={onClearOpenOnly}
                aria-label="Remove Open Now filter"
                className="rounded-full p-0.5 hover:bg-emerald-600/20"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        )}

        {hasSearch && (
          <span className="inline-flex items-center gap-1 rounded-full bg-background border border-border text-foreground px-2.5 py-1 text-[11px] font-bold">
            &ldquo;{trimmedQuery}&rdquo;
            {onClearSearch && (
              <button
                type="button"
                onClick={onClearSearch}
                aria-label="Clear search query"
                className="rounded-full p-0.5 hover:bg-muted"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        )}
      </div>

      {hasAnyFilter && onClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1 text-[11px] font-bold text-foreground hover:bg-muted transition-colors shrink-0"
        >
          <X className="h-3 w-3" /> Clear All
        </button>
      )}
    </div>
  );
}
