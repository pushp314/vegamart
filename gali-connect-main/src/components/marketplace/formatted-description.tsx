import { normalizeProductDescription } from "@/lib/product-display";
import { cn } from "@/lib/utils";

interface FormattedDescriptionProps {
  description?: string | null;
  className?: string;
}

/**
 * Renders plain-text multiline descriptions cleanly with preserved line breaks
 * and blank lines while preventing HTML injection.
 */
export function FormattedDescription({ description, className }: FormattedDescriptionProps) {
  const normalized = normalizeProductDescription(description);
  if (!normalized) return null;

  return (
    <div
      data-testid="product-description"
      className={cn(
        "whitespace-pre-wrap break-words text-[13.5px] lg:text-[15px] text-muted-foreground leading-relaxed max-w-4xl",
        className,
      )}
    >
      {normalized}
    </div>
  );
}
