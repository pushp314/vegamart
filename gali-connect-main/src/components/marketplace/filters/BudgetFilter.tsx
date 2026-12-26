import { useEffect, useRef, useState } from "react";
import { ChevronDown, IndianRupee, X } from "lucide-react";

export const DEFAULT_BUDGET_PRESETS = [100, 200, 300, 500, 1000] as const;

interface PricePresetRange {
  label: string;
  min: number | null;
  max: number | null;
}

const STANDARD_PRICE_PRESETS: readonly PricePresetRange[] = [
  { label: "Under ₹100", min: null, max: 100 },
  { label: "₹100 – ₹300", min: 100, max: 300 },
  { label: "₹300 – ₹500", min: 300, max: 500 },
  { label: "Under ₹1,000", min: null, max: 1000 },
  { label: "₹1,000+", min: 1000, max: null },
];

const ELECTRONICS_PRICE_PRESETS: readonly PricePresetRange[] = [
  { label: "Under ₹10,000", min: null, max: 10000 },
  { label: "₹10k – ₹25k", min: 10000, max: 25000 },
  { label: "₹25k – ₹50k", min: 25000, max: 50000 },
  { label: "₹50k – ₹80k", min: 50000, max: 80000 },
  { label: "₹80,000+", min: 80000, max: null },
];

export function formatPriceRangeLabel(
  minPrice?: number | null,
  maxPrice?: number | null,
): string | null {
  const hasMin = minPrice !== null && minPrice !== undefined && Number.isFinite(minPrice);
  const hasMax = maxPrice !== null && maxPrice !== undefined && Number.isFinite(maxPrice);
  if (hasMin && hasMax) {
    return `₹${Number(minPrice).toLocaleString("en-IN")} – ₹${Number(maxPrice).toLocaleString("en-IN")}`;
  }
  if (hasMin) return `From ₹${Number(minPrice).toLocaleString("en-IN")}`;
  if (hasMax) return `Under ₹${Number(maxPrice).toLocaleString("en-IN")}`;
  return null;
}

export interface BudgetFilterProps {
  title?: string;
  minPrice?: number | null;
  maxPrice: number | null;
  onChange?: (nextMaxPrice: number | null) => void;
  onRangeChange?: (nextMin: number | null, nextMax: number | null) => void;
  presets?: readonly number[];
  isElectronicsMode?: boolean;
  className?: string;
}

export function BudgetFilter({
  title = "Price Range",
  minPrice = null,
  maxPrice,
  onChange,
  onRangeChange,
  presets,
  isElectronicsMode = false,
  className = "",
}: BudgetFilterProps) {
  const [open, setOpen] = useState(false);
  const [minDraft, setMinDraft] = useState(minPrice !== null && minPrice !== undefined ? String(minPrice) : "");
  const [maxDraft, setMaxDraft] = useState(maxPrice !== null && maxPrice !== undefined ? String(maxPrice) : "");
  const [validationError, setValidationError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMinDraft(minPrice !== null && minPrice !== undefined ? String(minPrice) : "");
    setMaxDraft(maxPrice !== null && maxPrice !== undefined ? String(maxPrice) : "");
    setValidationError(null);
  }, [minPrice, maxPrice, open]);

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

  const commitRange = (nextMin: number | null, nextMax: number | null) => {
    if (onRangeChange) {
      onRangeChange(nextMin, nextMax);
    } else if (onChange) {
      onChange(nextMax);
    }
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    const minTrim = minDraft.trim();
    const maxTrim = maxDraft.trim();

    let nextMin: number | null = null;
    let nextMax: number | null = null;

    if (minTrim !== "") {
      const parsedMin = Number(minTrim);
      if (!Number.isFinite(parsedMin) || parsedMin < 0) {
        setValidationError("Minimum price must be ₹0 or more.");
        return;
      }
      nextMin = Math.round(parsedMin);
    }

    if (maxTrim !== "") {
      const parsedMax = Number(maxTrim);
      if (!Number.isFinite(parsedMax) || parsedMax <= 0) {
        setValidationError("Maximum price must be greater than ₹0.");
        return;
      }
      nextMax = Math.round(parsedMax);
    }

    if (nextMin !== null && nextMax !== null && nextMin > nextMax) {
      setValidationError("Min price cannot be greater than Max price.");
      return;
    }

    setValidationError(null);
    commitRange(nextMin, nextMax);
    setOpen(false);
  };

  const handleClear = () => {
    setMinDraft("");
    setMaxDraft("");
    setValidationError(null);
    commitRange(null, null);
    setOpen(false);
  };

  const rangeLabel = formatPriceRangeLabel(minPrice, maxPrice);
  const isActive = rangeLabel !== null;
  const quickRanges: readonly PricePresetRange[] = presets
    ? presets.map((p) => ({ label: `Under ₹${p.toLocaleString("en-IN")}`, min: null, max: p }))
    : isElectronicsMode
      ? ELECTRONICS_PRICE_PRESETS
      : STANDARD_PRICE_PRESETS;

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="price-filter-trigger"
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition-all whitespace-nowrap ${
          isActive
            ? "border-emerald-600 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300"
            : "border-border bg-card text-foreground hover:border-emerald-500/60"
        }`}
      >
        <IndianRupee className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span>{rangeLabel ? rangeLabel : title}</span>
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
            role="dialog"
            aria-label="Filter by price range"
            className="fixed inset-x-3 bottom-20 z-50 rounded-2xl border border-border bg-popover p-4 shadow-xl sm:absolute sm:inset-auto sm:left-0 sm:top-full sm:mt-2 sm:w-80 sm:z-50"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-foreground">Price Range (₹)</h4>
                <p className="text-[11px] text-muted-foreground">
                  Enter custom minimum and maximum amounts
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close price filter"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted sm:hidden"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleApply} className="space-y-3">
              <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                {onRangeChange ? (
                  <div>
                    <label
                      htmlFor="filter-min-price"
                      className="mb-1 block text-[11px] font-semibold text-muted-foreground"
                    >
                      Min (₹)
                    </label>
                    <input
                      id="filter-min-price"
                      type="number"
                      min={0}
                      step="1"
                      inputMode="numeric"
                      value={minDraft}
                      onChange={(e) => {
                        setMinDraft(e.target.value);
                        setValidationError(null);
                      }}
                      placeholder="0"
                      aria-label="Minimum price in rupees"
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                ) : (
                  <div className="text-[11px] text-muted-foreground pb-2">Up to</div>
                )}

                <span className="pb-2 text-xs font-bold text-muted-foreground">–</span>

                <div>
                  <label
                    htmlFor="filter-max-price"
                    className="mb-1 block text-[11px] font-semibold text-muted-foreground"
                  >
                    Max (₹)
                  </label>
                  <input
                    id="filter-max-price"
                    type="number"
                    min={1}
                    step="1"
                    inputMode="numeric"
                    value={maxDraft}
                    onChange={(e) => {
                      setMaxDraft(e.target.value);
                      setValidationError(null);
                    }}
                    placeholder="Any"
                    aria-label="Maximum price in rupees"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {validationError && (
                <p className="rounded-lg bg-destructive/10 px-2.5 py-1.5 text-[11px] font-semibold text-destructive">
                  {validationError}
                </p>
              )}

              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Quick Presets
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {quickRanges.map((preset) => {
                    const selected =
                      (preset.min ?? null) === (minPrice ?? null) &&
                      (preset.max ?? null) === (maxPrice ?? null);
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setMinDraft(preset.min !== null ? String(preset.min) : "");
                          setMaxDraft(preset.max !== null ? String(preset.max) : "");
                          setValidationError(null);
                          commitRange(preset.min, preset.max);
                          setOpen(false);
                        }}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          selected
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-border bg-muted/40 text-foreground hover:border-emerald-500/60"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/70">
                <button
                  type="button"
                  onClick={handleClear}
                  className="rounded-xl px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  Clear
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2 text-xs font-bold text-white shadow-xs transition-colors"
                >
                  Apply Price
                </button>
              </div>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
