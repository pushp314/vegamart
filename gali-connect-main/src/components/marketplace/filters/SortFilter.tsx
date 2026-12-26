import { useEffect, useRef, useState } from "react";
import { ArrowUpDown, Check, ChevronDown, Clock, Leaf, X } from "lucide-react";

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
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "name_asc", label: "Name: A to Z" },
  { value: "name_desc", label: "Name: Z to A" },
  { value: "rating", label: "Top Rated" },
  { value: "popularity", label: "Popular" },
  { value: "newest", label: "Newest First" },
] as const;

export const VENDOR_SORT_OPTIONS: readonly SortOptionItem[] = [
  { value: "relevance", label: "Recommended" },
  { value: "rating", label: "Top Rated" },
  { value: "distance", label: "Nearest First" },
  { value: "name_asc", label: "Name: A to Z" },
  { value: "name_desc", label: "Name: Z to A" },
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
  hideVegToggle?: boolean;
  openOnly?: boolean;
  onOpenOnlyChange?: (next: boolean) => void;
  className?: string;
}

export function SortFilter({
  title = "Sort",
  sort,
  onSortChange,
  options = PRODUCT_SORT_OPTIONS,
  vegOnly = false,
  onVegOnlyChange,
  hideVegToggle = false,
  openOnly = false,
  onOpenOnlyChange,
  className = "",
}: SortFilterProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeSort = sort || "relevance";
  const activeOptionLabel =
    options.find((opt) => opt.value === activeSort)?.label ?? "Recommended";
  const isCustomSort = activeSort !== "relevance";

  return (
    <div className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
      <div ref={containerRef} className="relative inline-block">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="listbox"
          data-testid="sort-filter-trigger"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition-all whitespace-nowrap ${
            isCustomSort
              ? "border-emerald-600 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300"
              : "border-border bg-card text-foreground hover:border-emerald-500/60"
          }`}
        >
          <ArrowUpDown className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          <span>{isCustomSort ? activeOptionLabel : title}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>

        {open && (
          <>
            <div
              className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px] sm:hidden"
              onClick={() => setOpen(false)}
            />
            <div
              role="listbox"
              aria-label={title}
              className="fixed inset-x-3 bottom-20 z-50 rounded-2xl border border-border bg-popover p-2 shadow-xl sm:absolute sm:inset-auto sm:left-0 sm:top-full sm:mt-2 sm:w-52 sm:z-50"
            >
              <div className="mb-1 flex items-center justify-between px-2 py-1 sm:hidden">
                <span className="text-xs font-bold text-foreground">{title}</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close sort menu"
                  className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-0.5">
                {options.map((option) => {
                  const isSelected = activeSort === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSortChange(option.value);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                        isSelected
                          ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"
                          : "text-foreground hover:bg-muted"
                      }`}
                    >
                      <span>{option.label}</span>
                      {isSelected && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {onVegOnlyChange && !hideVegToggle && (
        <button
          type="button"
          onClick={() => onVegOnlyChange(!vegOnly)}
          aria-pressed={vegOnly}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition-all whitespace-nowrap ${
            vegOnly
              ? "border-emerald-600 bg-emerald-600 text-white"
              : "border-border bg-card text-foreground hover:border-emerald-500/60"
          }`}
        >
          <Leaf className={`h-3.5 w-3.5 ${vegOnly ? "text-white" : "text-emerald-600"}`} />
          Veg Only
        </button>
      )}

      {onOpenOnlyChange && (
        <button
          type="button"
          onClick={() => onOpenOnlyChange(!openOnly)}
          aria-pressed={openOnly}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition-all whitespace-nowrap ${
            openOnly
              ? "border-emerald-600 bg-emerald-600 text-white"
              : "border-border bg-card text-foreground hover:border-emerald-500/60"
          }`}
        >
          <Clock className={`h-3.5 w-3.5 ${openOnly ? "text-white" : "text-emerald-600"}`} />
          Open Now
        </button>
      )}
    </div>
  );
}
