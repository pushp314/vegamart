import { ArrowUpDown, Check, Clock, Leaf } from "lucide-react";

export type ProductSortOption =
  | "relevance"
  | "price_asc"
  | "price_desc"
  | "name_asc"
  | "name_desc"
  | "rating"
  | "popularity"
  | "newest";

export type VendorSortOption =
  | "relevance"
  | "rating"
  | "distance"
  | "name_asc"
  | "name_desc"
  | "newest";

export interface SortOptionItem {
  value: string;
  label: string;
}

export const PRODUCT_SORT_OPTIONS: readonly SortOptionItem[] = [
  { value: "relevance", label: "Recommended" },
  { value: "price_asc", label: "Low to High" },
  { value: "price_desc", label: "High to Low" },
  { value: "name_asc", label: "A to Z" },
  { value: "name_desc", label: "Z to A" },
  { value: "rating", label: "Top Rated" },
  { value: "popularity", label: "Popular" },
  { value: "newest", label: "Newest" },
] as const;

export const VENDOR_SORT_OPTIONS: readonly SortOptionItem[] = [
  { value: "relevance", label: "Recommended" },
  { value: "rating", label: "Top Rated" },
  { value: "distance", label: "Nearest" },
  { value: "name_asc", label: "A to Z" },
  { value: "name_desc", label: "Z to A" },
  { value: "newest", label: "Newest" },
] as const;

export function getSortOptionLabel(
  value?: string | null,
  options: readonly SortOptionItem[] = PRODUCT_SORT_OPTIONS,
): string | null {
  if (!value || value === "relevance") return null;
  return options.find((opt) => opt.value === value)?.label ?? null;
}

export interface SortFilterProps {
  title?: string;
  sort: string;
  onSortChange: (nextSort: string) => void;
  options?: readonly SortOptionItem[];
  vegOnly?: boolean;
  onVegOnlyChange?: (next: boolean) => void;
  openOnly?: boolean;
  onOpenOnlyChange?: (next: boolean) => void;
  className?: string;
}

export function SortFilter({
  title = "Sort & Quick Filters",
  sort,
  onSortChange,
  options = PRODUCT_SORT_OPTIONS,
  vegOnly = false,
  onVegOnlyChange,
  openOnly = false,
  onOpenOnlyChange,
  className = "",
}: SortFilterProps) {
  const activeSort = sort || "relevance";
  const hasActiveExtras = activeSort !== "relevance" || vegOnly || openOnly;

  return (
    <section aria-label={title} className={`space-y-2.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm sm:text-base font-bold tracking-tight text-foreground flex items-center gap-1.5">
          <ArrowUpDown className="h-4 w-4 text-emerald-600" />
          {title}
        </h3>
        {hasActiveExtras && (
          <button
            type="button"
            onClick={() => {
              onSortChange("relevance");
              onVegOnlyChange?.(false);
              onOpenOnlyChange?.(false);
            }}
            className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            Reset Sort
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {options.map((option) => {
          const isSelected = activeSort === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() =>
                onSortChange(isSelected && option.value !== "relevance" ? "relevance" : option.value)
              }
              aria-pressed={isSelected}
              className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold shadow-xs transition-all border ${
                isSelected
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                  : "bg-card text-foreground border-border hover:border-emerald-500/60"
              }`}
            >
              {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
              {option.label}
            </button>
          );
        })}

        {onVegOnlyChange && (
          <button
            type="button"
            onClick={() => onVegOnlyChange(!vegOnly)}
            aria-pressed={vegOnly}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold shadow-xs transition-all border ${
              vegOnly
                ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                : "bg-card text-foreground border-border hover:border-emerald-500/60"
            }`}
          >
            <Leaf className={`h-3 w-3 ${vegOnly ? "text-white" : "text-emerald-600"}`} />
            Veg Only
          </button>
        )}

        {onOpenOnlyChange && (
          <button
            type="button"
            onClick={() => onOpenOnlyChange(!openOnly)}
            aria-pressed={openOnly}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold shadow-xs transition-all border ${
              openOnly
                ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                : "bg-card text-foreground border-border hover:border-emerald-500/60"
            }`}
          >
            <Clock className={`h-3 w-3 ${openOnly ? "text-white" : "text-emerald-600"}`} />
            Open Now
          </button>
        )}
      </div>
    </section>
  );
}
