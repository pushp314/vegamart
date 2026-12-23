export interface VendorBannerSource {
  banner_urls?: unknown;
  banner_url?: unknown;
}

/**
 * Normalizes vendor banner sources into an ordered, deduplicated list of image URLs.
 * Supports zero, one, or multiple banners safely without emitting empty entries.
 */
export function normalizeVendorBanners(
  source?: VendorBannerSource | null,
  fallbackCover?: string | null,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  if (Array.isArray(source?.banner_urls)) {
    for (const raw of source.banner_urls) {
      if (typeof raw !== "string") continue;
      const trimmed = raw.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      result.push(trimmed);
    }
  }

  if (result.length === 0 && typeof source?.banner_url === "string") {
    const trimmed = source.banner_url.trim();
    if (trimmed) {
      result.push(trimmed);
    }
  }

  if (result.length === 0 && typeof fallbackCover === "string" && fallbackCover.trim()) {
    result.push(fallbackCover.trim());
  }

  return result;
}

/**
 * Normalizes CRLF line endings while preserving internal newlines, empty lines,
 * and paragraph breaks. Returns an empty string if only whitespace exists.
 */
export function normalizeProductDescription(description?: string | null): string {
  if (typeof description !== "string") return "";
  if (description.trim().length === 0) return "";
  return description.replace(/\r\n?/g, "\n");
}

export interface ProductImageLike {
  id?: string | null;
  url: string;
  is_primary?: boolean | null;
  sort_order?: number | null;
}

export function isVideoMediaUrl(url?: string | null): boolean {
  return typeof url === "string" && /\.(mp4|webm|ogg)$/i.test(url.trim());
}

/**
 * Resolves the canonical default non-video image for a product
 * (`is_primary` first, then lowest `sort_order`).
 */
export function getDefaultProductImage(
  product?: { images?: ProductImageLike[] | null; image_url?: string | null } | null,
): { id?: string; url: string } | null {
  const images = Array.isArray(product?.images)
    ? [...product.images]
        .filter((img) => typeof img?.url === "string" && img.url.trim().length > 0 && !isVideoMediaUrl(img.url))
        .sort((a, b) => {
          const primaryDiff = (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0);
          if (primaryDiff !== 0) return primaryDiff;
          return (a.sort_order ?? 0) - (b.sort_order ?? 0);
        })
    : [];

  if (images.length > 0 && images[0]) {
    return {
      ...(images[0].id ? { id: images[0].id } : {}),
      url: images[0].url.trim(),
    };
  }

  if (typeof product?.image_url === "string" && product.image_url.trim().length > 0) {
    return { url: product.image_url.trim() };
  }

  return null;
}

export function resolveOrderItemImage(item?: {
  image_url?: string | null;
  selectedImageUrl?: string | null;
  product?: { images?: ProductImageLike[] | null; image_url?: string | null } | null;
}): string | null {
  const direct =
    (typeof item?.selectedImageUrl === "string" && item.selectedImageUrl.trim()) ||
    (typeof item?.image_url === "string" && item.image_url.trim()) ||
    null;
  if (direct) return direct;
  return getDefaultProductImage(item?.product)?.url ?? null;
}
