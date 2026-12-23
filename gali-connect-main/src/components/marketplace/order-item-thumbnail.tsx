import { useEffect, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils";

interface OrderItemThumbnailProps {
  src?: string | null;
  fallbackSrc?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
}

/**
 * Renders a 1:1 order/cart item thumbnail with graceful fallback to the product's
 * default image or a clean icon placeholder if stored media is unavailable or deleted.
 */
export function OrderItemThumbnail({
  src,
  fallbackSrc,
  alt,
  className = "h-11 w-11 rounded-xl bg-muted border border-border overflow-hidden shrink-0 grid place-items-center",
  iconClassName = "h-4 w-4 text-muted-foreground/50",
}: OrderItemThumbnailProps) {
  const normalizedSrc = typeof src === "string" && src.trim() ? src.trim() : null;
  const normalizedFallback =
    typeof fallbackSrc === "string" && fallbackSrc.trim() ? fallbackSrc.trim() : null;

  const [currentSrc, setCurrentSrc] = useState<string | null>(
    normalizedSrc ?? normalizedFallback,
  );
  const [triedFallback, setTriedFallback] = useState<boolean>(!normalizedSrc);

  useEffect(() => {
    setCurrentSrc(normalizedSrc ?? normalizedFallback);
    setTriedFallback(!normalizedSrc);
  }, [normalizedSrc, normalizedFallback]);

  const handleError = () => {
    if (!triedFallback && normalizedFallback && currentSrc !== normalizedFallback) {
      setTriedFallback(true);
      setCurrentSrc(normalizedFallback);
    } else {
      setCurrentSrc(null);
    }
  };

  return (
    <div className={cn("aspect-square overflow-hidden grid place-items-center", className)}>
      {currentSrc ? (
        <img
          src={currentSrc}
          alt={alt}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={handleError}
        />
      ) : (
        <ShoppingBag className={iconClassName} />
      )}
    </div>
  );
}
