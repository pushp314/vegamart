import { ApiError } from "./ApiError";
import { HttpStatus } from "./httpStatus";

export interface ProductImageCandidate {
  id?: string | null;
  url: string;
  is_primary?: boolean | null;
  sort_order?: number | null;
}

export interface ResolvedProductImage {
  selected_image_id: string | null;
  image_url: string | null;
}

/**
 * Resolves the canonical default image for a product (`is_primary` first, then lowest `sort_order`).
 */
export function getDefaultProductImage(
  images?: ProductImageCandidate[] | null,
): ProductImageCandidate | null {
  if (!Array.isArray(images) || images.length === 0) {
    return null;
  }
  const sorted = [...images].sort((a, b) => {
    const primaryDiff = (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0);
    if (primaryDiff !== 0) return primaryDiff;
    return (a.sort_order ?? 0) - (b.sort_order ?? 0);
  });
  return sorted[0] ?? null;
}

/**
 * Validates that any customer-selected image belongs to the given product,
 * falling back to the product's default image when no explicit selection is provided.
 */
export function resolveValidatedProductImage(
  images?: ProductImageCandidate[] | null,
  selection?: {
    selected_image_id?: string | null;
    selected_image_url?: string | null;
  } | null,
): ResolvedProductImage {
  const requestedId =
    typeof selection?.selected_image_id === "string" && selection.selected_image_id.trim().length > 0
      ? selection.selected_image_id.trim()
      : null;
  const requestedUrl =
    typeof selection?.selected_image_url === "string" &&
    selection.selected_image_url.trim().length > 0
      ? selection.selected_image_url.trim()
      : null;

  if (!requestedId && !requestedUrl) {
    const def = getDefaultProductImage(images);
    return {
      selected_image_id: def?.id ?? null,
      image_url: def?.url ?? null,
    };
  }

  const list = Array.isArray(images) ? images : [];

  if (requestedId) {
    const matchById = list.find((img) => img.id === requestedId);
    if (!matchById) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        "Selected product image does not belong to this product.",
        { code: "INVALID_PRODUCT_IMAGE" },
      );
    }
    if (requestedUrl && matchById.url.trim() !== requestedUrl) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        "Selected product image URL does not match the product image.",
        { code: "INVALID_PRODUCT_IMAGE" },
      );
    }
    return {
      selected_image_id: matchById.id ?? requestedId,
      image_url: matchById.url,
    };
  }

  const matchByUrl = list.find((img) => img.url.trim() === requestedUrl);
  if (!matchByUrl) {
    throw new ApiError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      "Selected product image does not belong to this product.",
      { code: "INVALID_PRODUCT_IMAGE" },
    );
  }

  return {
    selected_image_id: matchByUrl.id ?? null,
    image_url: matchByUrl.url,
  };
}
