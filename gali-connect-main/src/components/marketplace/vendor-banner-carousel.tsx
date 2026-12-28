import { useEffect, useState, type ReactNode } from "react";
import useEmblaCarousel from "embla-carousel-react";
import { ArrowLeft, ArrowRight, Store } from "lucide-react";

const DEFAULT_STORE_BANNER =
  "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&h=600&fit=crop";

interface VendorBannerCarouselProps {
  banners: string[];
  businessName: string;
  autoSlideMs?: number;
  className?: string;
  fallbackBannerUrl?: string;
  children?: ReactNode;
}

/**
 * Responsive store hero banner carousel.
 * - 0 banners: renders clean store cover fallback with no controls or timer.
 * - 1 banner: renders single hero image with no controls, drag, or timer.
 * - 2+ banners: enables swipe, prev/next buttons, dots, and 3s auto-slide with timer cleanup.
 */
export function VendorBannerCarousel({
  banners,
  businessName,
  autoSlideMs = 3000,
  className = "relative h-56 sm:h-72 lg:h-80 overflow-hidden group bg-emerald-950",
  fallbackBannerUrl = DEFAULT_STORE_BANNER,
  children,
}: VendorBannerCarouselProps) {
  const hasMultiple = banners.length > 1;
  const [emblaRef, emblaApi] = useEmblaCarousel({
    loop: hasMultiple,
    watchDrag: hasMultiple,
  });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    setSelectedIndex(0);
    if (emblaApi) {
      emblaApi.reInit({ loop: hasMultiple, watchDrag: hasMultiple });
      emblaApi.scrollTo(0, true);
    }
  }, [emblaApi, hasMultiple, banners.length]);

  useEffect(() => {
    if (!emblaApi) return;
    const onSelect = () => setSelectedIndex(emblaApi.selectedScrollSnap());
    emblaApi.on("select", onSelect);
    emblaApi.on("reInit", onSelect);
    return () => {
      emblaApi.off("select", onSelect);
      emblaApi.off("reInit", onSelect);
    };
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi || !hasMultiple || isPaused || autoSlideMs <= 0) return;
    const timer = window.setInterval(() => {
      emblaApi.scrollNext();
    }, autoSlideMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [emblaApi, hasMultiple, isPaused, autoSlideMs, selectedIndex]);

  return (
    <div
      className={className}
      ref={hasMultiple ? emblaRef : undefined}
      onMouseEnter={() => hasMultiple && setIsPaused(true)}
      onMouseLeave={() => hasMultiple && setIsPaused(false)}
      onTouchStart={() => hasMultiple && setIsPaused(true)}
      onTouchEnd={() => hasMultiple && setIsPaused(false)}
    >
      {banners.length === 0 ? (
        <div className="relative h-full w-full flex items-center justify-center bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-950">
          <img
            src={fallbackBannerUrl}
            alt={`${businessName} cover`}
            className="h-full w-full object-cover opacity-55"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
          />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-25">
            <Store className="h-16 w-16 text-white" />
          </div>
        </div>
      ) : banners.length === 1 ? (
        <div className="h-full w-full relative">
          <img
            src={banners[0]}
            alt={`${businessName} banner`}
            className="h-full w-full object-cover"
            onError={(e) => {
              (e.target as HTMLImageElement).src = fallbackBannerUrl;
            }}
          />
        </div>
      ) : (
        <div className="flex h-full w-full touch-pan-y">
          {banners.map((url, index) => (
            <div key={`${url}-${index}`} className="flex-[0_0_100%] min-w-0 h-full relative">
              <img
                src={url}
                alt={`${businessName} banner ${index + 1}`}
                className="h-full w-full object-cover"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = fallbackBannerUrl;
                }}
              />
            </div>
          ))}
        </div>
      )}

      {/* Dark Overlay for High Contrast Text */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

      {children}

      {/* Dot Indicators */}
      {hasMultiple && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 bg-black/40 backdrop-blur-md px-3 py-1.5 rounded-full">
          {banners.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => emblaApi?.scrollTo(i)}
              className={`h-2 rounded-full transition-all ${
                i === selectedIndex ? "bg-white w-5" : "bg-white/50 w-2 hover:bg-white/80"
              }`}
              aria-label={`Go to slide ${i + 1}`}
            />
          ))}
        </div>
      )}

      {/* Prev / Next Slide Navigation Controls */}
      {hasMultiple && (
        <>
          <button
            type="button"
            onClick={() => emblaApi?.scrollPrev()}
            aria-label="Previous banner"
            className="absolute left-3 top-1/2 -translate-y-1/2 z-10 h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md text-white grid place-items-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-all shadow-md"
          >
            <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
          <button
            type="button"
            onClick={() => emblaApi?.scrollNext()}
            aria-label="Next banner"
            className="absolute right-3 top-1/2 -translate-y-1/2 z-10 h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md text-white grid place-items-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-all shadow-md"
          >
            <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
        </>
      )}
    </div>
  );
}

interface VendorCardBannerProps {
  banners: string[];
  businessName: string;
  autoSlideMs?: number;
  fallbackBannerUrl?: string;
}

/**
 * Lightweight auto-rotating banner image for homepage vendor cards.
 * Keeps card click navigation and horizontal scroll containers conflict-free
 * (no nested Embla drag handlers or extra buttons inside <Link>).
 */
export function VendorCardBanner({
  banners,
  businessName,
  autoSlideMs = 3000,
  fallbackBannerUrl = DEFAULT_STORE_BANNER,
}: VendorCardBannerProps) {
  const slides = banners.length > 0 ? banners : [fallbackBannerUrl];
  const hasMultiple = slides.length > 1;
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [loadedIndexes, setLoadedIndexes] = useState<number[]>([0]);

  useEffect(() => {
    setActiveIndex(0);
    setLoadedIndexes([0]);
  }, [slides.length, slides[0]]);

  useEffect(() => {
    if (!hasMultiple || isPaused || autoSlideMs <= 0) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => {
        const next = (prev + 1) % slides.length;
        setLoadedIndexes((curr) => (curr.includes(next) ? curr : [...curr, next]));
        return next;
      });
    }, autoSlideMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [hasMultiple, isPaused, autoSlideMs, slides.length]);

  return (
    <div
      className="relative h-full w-full"
      onMouseEnter={() => hasMultiple && setIsPaused(true)}
      onMouseLeave={() => hasMultiple && setIsPaused(false)}
      onTouchStart={() => hasMultiple && setIsPaused(true)}
      onTouchEnd={() => hasMultiple && setIsPaused(false)}
    >
      {slides.length === 1 ? (
        <img
          src={slides[0]}
          alt={businessName}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          loading="lazy"
          decoding="async"
          onError={(e) => {
            const img = e.target as HTMLImageElement;
            if (img.src !== fallbackBannerUrl) img.src = fallbackBannerUrl;
          }}
        />
      ) : (
        slides.map((url, idx) =>
          loadedIndexes.includes(idx) ? (
            <img
              key={`${url}-${idx}`}
              src={url}
              alt={idx === 0 ? businessName : `${businessName} banner ${idx + 1}`}
              loading="lazy"
              decoding="async"
              onError={(e) => {
                const img = e.target as HTMLImageElement;
                if (img.src !== fallbackBannerUrl) img.src = fallbackBannerUrl;
              }}
              className={`absolute inset-0 h-full w-full object-cover transition-all duration-700 ease-in-out group-hover:scale-105 ${
                idx === activeIndex ? "opacity-100" : "opacity-0 pointer-events-none"
              }`}
            />
          ) : null,
        )
      )}

      {hasMultiple && (
        <div
          className="pointer-events-none absolute bottom-2.5 right-3 z-10 flex items-center gap-1 rounded-full bg-black/45 px-2 py-1 backdrop-blur-sm"
          aria-hidden="true"
        >
          {slides.map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === activeIndex ? "w-3.5 bg-white" : "w-1.5 bg-white/50"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
