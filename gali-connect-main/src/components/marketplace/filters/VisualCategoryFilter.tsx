import { Link } from "@tanstack/react-router";
import { Check, LayoutGrid, ShoppingBag } from "lucide-react";

export interface VisualCategoryItem {
  id: string;
  name: string;
  slug?: string;
  image_url?: string | null;
  icon?: string | null;
}

export interface VisualCategoryFilterProps {
  title?: string;
  subtitle?: string;
  items: VisualCategoryItem[];
  selectedId: string | null;
  onSelect: (categoryId: string | null, item?: VisualCategoryItem) => void;
  includeAll?: boolean;
  allLabel?: string;
  seeAllLabel?: string;
  seeAllTo?: string;
  seeAllParams?: Record<string, string>;
  onSeeAll?: () => void;
  isLoading?: boolean;
  leadingSlot?: React.ReactNode;
  className?: string;
}

export function VisualCategoryFilter({
  title = "Categories",
  subtitle,
  items,
  selectedId,
  onSelect,
  includeAll = true,
  allLabel = "All Products",
  seeAllLabel = "See All",
  seeAllTo,
  seeAllParams,
  onSeeAll,
  isLoading = false,
  leadingSlot,
  className = "",
}: VisualCategoryFilterProps) {
  const isAllSelected = selectedId === null || selectedId === "" || selectedId === "all";

  return (
    <section aria-label={title} className={`space-y-3 ${className}`}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-foreground">
            {title}
          </h2>
          {subtitle && <p className="text-xs sm:text-[13px] text-muted-foreground">{subtitle}</p>}
        </div>

        {seeAllTo ? (
          <Link
            to={seeAllTo as never}
            params={seeAllParams as never}
            className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
          >
            {seeAllLabel} →
          </Link>
        ) : onSeeAll ? (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
          >
            {seeAllLabel} →
          </button>
        ) : null}
      </div>

      <div className="-mx-1 flex items-stretch gap-3 overflow-x-auto no-scrollbar px-1 py-1.5 snap-x">
        {leadingSlot}

        {includeAll && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            aria-pressed={isAllSelected}
            className={`group relative shrink-0 snap-start w-[88px] sm:w-[98px] rounded-2xl p-2 flex flex-col items-center gap-2 transition-all text-center ${
              isAllSelected
                ? "border-2 border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/30 shadow-md"
                : "border border-border bg-card shadow-xs hover:border-emerald-400/70 hover:shadow-sm"
            }`}
          >
            {isAllSelected && (
              <span
                aria-hidden="true"
                className="absolute -right-1.5 -top-1.5 z-10 grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-white shadow-sm"
              >
                <Check className="h-3 w-3 stroke-[3]" />
              </span>
            )}
            <div
              className={`grid h-14 w-14 sm:h-16 sm:w-16 place-items-center rounded-xl transition-colors ${
                isAllSelected
                  ? "bg-emerald-600 text-white"
                  : "bg-muted text-muted-foreground group-hover:text-foreground"
              }`}
            >
              <LayoutGrid className="h-6 w-6 sm:h-7 sm:w-7" />
            </div>
            <span
              className={`text-[11px] sm:text-xs leading-tight line-clamp-2 ${
                isAllSelected
                  ? "font-extrabold text-emerald-800 dark:text-emerald-300"
                  : "font-semibold text-foreground/85"
              }`}
            >
              {allLabel}
            </span>
          </button>
        )}

        {isLoading &&
          items.length === 0 &&
          Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="shrink-0 w-[88px] sm:w-[98px] rounded-2xl border border-border bg-card p-2 flex flex-col items-center gap-2 animate-pulse"
            >
              <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-xl bg-muted" />
              <div className="h-3 w-12 rounded-full bg-muted" />
            </div>
          ))}

        {items.map((item) => {
          const isSelected = !isAllSelected && selectedId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(isSelected ? null : item.id, item)}
              aria-pressed={isSelected}
              className={`group relative shrink-0 snap-start w-[88px] sm:w-[98px] rounded-2xl p-2 flex flex-col items-center gap-2 transition-all text-center ${
                isSelected
                  ? "border-2 border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/30 shadow-md"
                  : "border border-border bg-card shadow-xs hover:border-emerald-400/70 hover:shadow-sm"
              }`}
            >
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="absolute -right-1.5 -top-1.5 z-10 grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-white shadow-sm"
                >
                  <Check className="h-3 w-3 stroke-[3]" />
                </span>
              )}
              <div className="grid h-14 w-14 sm:h-16 sm:w-16 place-items-center overflow-hidden rounded-xl bg-muted/60">
                {item.image_url ? (
                  <img
                    src={item.image_url}
                    alt={item.name}
                    loading="lazy"
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : item.icon ? (
                  <span className="text-2xl sm:text-3xl leading-none">{item.icon}</span>
                ) : (
                  <ShoppingBag className="h-6 w-6 text-muted-foreground" />
                )}
              </div>
              <span
                className={`text-[11px] sm:text-xs leading-tight line-clamp-2 ${
                  isSelected
                    ? "font-extrabold text-emerald-800 dark:text-emerald-300"
                    : "font-semibold text-foreground/85 group-hover:text-foreground"
                }`}
              >
                {item.name}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
