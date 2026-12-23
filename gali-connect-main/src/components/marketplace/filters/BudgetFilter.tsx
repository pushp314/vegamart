import { useEffect, useState } from "react";
import { Check, IndianRupee, X } from "lucide-react";

export const DEFAULT_BUDGET_PRESETS = [100, 200, 300, 500, 1000] as const;

export interface BudgetFilterProps {
  title?: string;
  maxPrice: number | null;
  onChange: (nextMaxPrice: number | null) => void;
  presets?: readonly number[];
  className?: string;
}

export function BudgetFilter({
  title = "Budget Filter",
  maxPrice,
  onChange,
  presets = DEFAULT_BUDGET_PRESETS,
  className = "",
}: BudgetFilterProps) {
  const isCustomActive = maxPrice !== null && !presets.includes(maxPrice);
  const [customInput, setCustomInput] = useState(
    isCustomActive && maxPrice !== null ? String(maxPrice) : "",
  );
  const [showCustomInput, setShowCustomInput] = useState(isCustomActive);

  useEffect(() => {
    if (maxPrice !== null && !presets.includes(maxPrice)) {
      setCustomInput(String(maxPrice));
      setShowCustomInput(true);
    } else if (maxPrice === null) {
      setCustomInput("");
    }
  }, [maxPrice, presets]);

  const applyCustomBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(customInput.trim());
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return;
    }
    onChange(Math.round(numeric));
  };

  return (
    <section aria-label={title} className={`space-y-2.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm sm:text-base font-bold tracking-tight text-foreground flex items-center gap-1.5">
          <IndianRupee className="h-4 w-4 text-emerald-600" />
          {title}
        </h3>
        {maxPrice !== null && (
          <button
            type="button"
            onClick={() => {
              setCustomInput("");
              setShowCustomInput(false);
              onChange(null);
            }}
            className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            Clear Budget
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setCustomInput("");
            onChange(null);
          }}
          aria-pressed={maxPrice === null}
          className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold shadow-xs transition-all border ${
            maxPrice === null
              ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
              : "bg-card text-foreground border-border hover:border-emerald-500/60"
          }`}
        >
          {maxPrice === null && <Check className="h-3 w-3 stroke-[3]" />}
          Any
        </button>

        {presets.map((amount) => {
          const isSelected = maxPrice === amount;
          return (
            <button
              key={amount}
              type="button"
              onClick={() => onChange(isSelected ? null : amount)}
              aria-pressed={isSelected}
              className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold shadow-xs transition-all border ${
                isSelected
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                  : "bg-card text-foreground border-border hover:border-emerald-500/60"
              }`}
            >
              {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
              Under ₹{amount}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowCustomInput((v) => !v)}
          aria-expanded={showCustomInput}
          className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold shadow-xs transition-all border ${
            isCustomActive
              ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
              : "bg-card text-foreground border-border hover:border-emerald-500/60"
          }`}
        >
          {isCustomActive ? `Custom: ≤ ₹${maxPrice}` : "Custom Max"}
        </button>
      </div>

      {showCustomInput && (
        <form onSubmit={applyCustomBudget} className="flex flex-wrap items-center gap-2 pt-0.5">
          <div className="relative flex items-center">
            <span className="absolute left-3 text-xs font-bold text-muted-foreground">₹</span>
            <input
              type="number"
              min={1}
              step="1"
              inputMode="numeric"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Max amount"
              aria-label="Custom maximum budget in rupees"
              className="w-36 rounded-full border border-border bg-card pl-7 pr-3 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-xs"
            />
          </div>
          <button
            type="submit"
            disabled={!customInput.trim() || Number(customInput) <= 0}
            className="rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-4 py-1.5 text-xs font-bold shadow-xs transition-colors"
          >
            Apply
          </button>
          {isCustomActive && (
            <button
              type="button"
              onClick={() => {
                setCustomInput("");
                setShowCustomInput(false);
                onChange(null);
              }}
              aria-label="Remove custom budget"
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" /> Reset
            </button>
          )}
        </form>
      )}
    </section>
  );
}
