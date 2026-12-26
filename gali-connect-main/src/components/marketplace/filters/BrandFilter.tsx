import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, Smartphone, X } from "lucide-react";

export interface BrandOption {
  value: string;
  label: string;
}

export const MOBILE_BRAND_OPTIONS: readonly BrandOption[] = [
  { value: "apple", label: "Apple" },
  { value: "samsung", label: "Samsung" },
  { value: "oneplus", label: "OnePlus" },
  { value: "xiaomi", label: "Xiaomi" },
  { value: "redmi", label: "Redmi" },
  { value: "realme", label: "Realme" },
  { value: "vivo", label: "Vivo" },
  { value: "oppo", label: "Oppo" },
  { value: "motorola", label: "Motorola" },
  { value: "google", label: "Google" },
  { value: "nothing", label: "Nothing" },
  { value: "poco", label: "POCO" },
  { value: "iqoo", label: "iQOO" },
  { value: "nokia", label: "Nokia" },
  { value: "honor", label: "Honor" },
  { value: "infinix", label: "Infinix" },
  { value: "tecno", label: "Tecno" },
  { value: "asus", label: "Asus" },
  { value: "sony", label: "Sony" },
] as const;

const QUICK_CHIP_VALUES = [
  "apple",
  "samsung",
  "oneplus",
  "xiaomi",
  "redmi",
  "realme",
  "vivo",
  "oppo",
  "motorola",
  "google",
  "nothing",
  "poco",
];

const ELECTRONICS_KEYWORDS = [
  "mobile",
  "phone",
  "smartphone",
  "electronic",
  "gadget",
  "tablet",
  "ipad",
  "iphone",
  "android",
  "laptop",
  "macbook",
  "airpod",
  "earbud",
  "smartwatch",
  "tech",
  "accessor",
  "charger",
  "apple",
  "samsung",
  "oneplus",
  "xiaomi",
  "redmi",
  "realme",
  "vivo",
  "oppo",
  "motorola",
  "pixel",
  "nothing",
  "poco",
  "iqoo",
];

export function isMobileOrElectronicsContext(input: {
  categoryName?: string | null;
  categorySlug?: string | null;
  vendorCategoryName?: string | null;
  searchQuery?: string | null;
  activeBrand?: string | null;
  productNames?: Array<string | null | undefined>;
}): boolean {
  if (input.activeBrand?.trim()) return true;
  const haystacks = [
    input.categoryName,
    input.categorySlug,
    input.vendorCategoryName,
    input.searchQuery,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.toLowerCase());

  if (haystacks.some((text) => ELECTRONICS_KEYWORDS.some((kw) => text.includes(kw)))) {
    return true;
  }

  if (input.productNames && input.productNames.length > 0) {
    const phoneHits = input.productNames.filter((name) => {
      if (!name) return false;
      const lower = name.toLowerCase();
      return (
        lower.includes("iphone") ||
        lower.includes("galaxy ") ||
        lower.includes("oneplus") ||
        lower.includes("redmi") ||
        lower.includes("realme") ||
        lower.includes("pixel ") ||
        lower.includes("smartphone") ||
        lower.includes("mobile phone")
      );
    }).length;
    if (phoneHits >= 2) return true;
  }

  return false;
}

export function getBrandOptionLabel(
  value?: string | null,
  options: readonly BrandOption[] = MOBILE_BRAND_OPTIONS,
): string | null {
  if (!value || value.toLowerCase() === "all") return null;
  const normalized = value.trim().toLowerCase();
  const match = options.find((opt) => opt.value.toLowerCase() === normalized);
  if (match) return match.label;
  return value.trim().replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export interface BrandFilterProps {
  brand: string | null;
  onChange: (nextBrand: string | null) => void;
  options?: readonly BrandOption[];
  className?: string;
}

export function BrandFilter({
  brand,
  onChange,
  options = MOBILE_BRAND_OPTIONS,
  className = "",
}: BrandFilterProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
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

  const normalizedBrand = brand?.trim().toLowerCase() || null;
  const activeLabel = getBrandOptionLabel(normalizedBrand, options);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q),
    );
  }, [options, query]);

  const selectBrand = (next: string | null) => {
    onChange(next);
    setQuery("");
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        data-testid="brand-filter-trigger"
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition-all whitespace-nowrap ${
          normalizedBrand
            ? "border-emerald-600 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300"
            : "border-border bg-card text-foreground hover:border-emerald-500/60"
        }`}
      >
        <Smartphone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span>{activeLabel ? `Brand: ${activeLabel}` : "Brand"}</span>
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
            aria-label="Filter by brand"
            className="fixed inset-x-3 bottom-20 z-50 rounded-2xl border border-border bg-popover p-3 shadow-xl sm:absolute sm:inset-auto sm:left-0 sm:top-full sm:mt-2 sm:w-64 sm:z-50"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground">Select Brand</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close brand menu"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted sm:hidden"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search brand (e.g. Apple)…"
                aria-label="Search brands"
                className="w-full rounded-lg border border-border bg-background pl-8 pr-3 py-1.5 text-xs outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="max-h-60 overflow-y-auto space-y-0.5 pr-1">
              <button
                type="button"
                role="option"
                aria-selected={!normalizedBrand}
                onClick={() => selectBrand(null)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                  !normalizedBrand
                    ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <span>All Brands</span>
                {!normalizedBrand && <Check className="h-3.5 w-3.5 text-emerald-600" />}
              </button>

              {filteredOptions.length === 0 ? (
                <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                  No brand matching &ldquo;{query}&rdquo;
                </p>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = normalizedBrand === opt.value.toLowerCase();
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => selectBrand(isSelected ? null : opt.value)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                        isSelected
                          ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"
                          : "text-foreground hover:bg-muted"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {isSelected && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export interface BrandQuickChipsProps {
  brand: string | null;
  onChange: (nextBrand: string | null) => void;
  options?: readonly BrandOption[];
  className?: string;
}

export function BrandQuickChips({
  brand,
  onChange,
  options = MOBILE_BRAND_OPTIONS,
  className = "",
}: BrandQuickChipsProps) {
  const normalizedBrand = brand?.trim().toLowerCase() || null;
  const chips = useMemo(() => {
    const preferred = options.filter((opt) =>
      QUICK_CHIP_VALUES.includes(opt.value.toLowerCase()),
    );
    return preferred.length > 0 ? preferred : options.slice(0, 10);
  }, [options]);

  return (
    <div
      className={`flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 ${className}`}
      aria-label="Mobile and device brand filter"
    >
      <span className="shrink-0 text-[11px] font-bold uppercase tracking-wider text-muted-foreground mr-0.5">
        Brands:
      </span>
      <button
        type="button"
        onClick={() => onChange(null)}
        aria-pressed={!normalizedBrand}
        className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
          !normalizedBrand
            ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
            : "border-border bg-card text-foreground hover:border-emerald-500/60"
        }`}
      >
        {!normalizedBrand && <Check className="h-3 w-3 stroke-[3]" />}
        All
      </button>
      {chips.map((opt) => {
        const isSelected = normalizedBrand === opt.value.toLowerCase();
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(isSelected ? null : opt.value)}
            aria-pressed={isSelected}
            className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
              isSelected
                ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                : "border-border bg-card text-foreground hover:border-emerald-500/60"
            }`}
          >
            {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
