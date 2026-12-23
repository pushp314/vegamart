import { Prisma } from "@prisma/client";
import prisma from "../database/prisma";
import type { CartRow } from "../repositories/cart.repository";
import { resolveValidatedProductImage } from "./product-image";

/**
 * Builds an in-memory {@link CartRow} from a client-supplied items list, using
 * the authoritative current product prices and validated product images from the database.
 */
export async function cartFromItems(
  userId: string,
  items: Array<{
    product_id: string;
    quantity: number;
    selected_unit?: string;
    selected_image_id?: string | null;
    selected_image_url?: string | null;
  }>
): Promise<CartRow> {
  const ids = [...new Set(items.map((i) => i.product_id))];
  const products = await prisma.product.findMany({
    where: { id: { in: ids }, deleted_at: null },
    select: {
      id: true,
      name: true,
      slug: true,
      unit: true,
      price: true,
      mrp: true,
      tax_rate: true,
      variants: true,
      is_active: true,
      is_available: true,
      stock: true,
      vendor_id: true,
      category_id: true,
      images: {
        select: { id: true, url: true, alt_text: true, sort_order: true, is_primary: true },
        orderBy: [{ is_primary: "desc" }, { sort_order: "asc" }],
      },
    },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const now = new Date();
  return {
    id: "",
    user_id: userId,
    created_at: now,
    updated_at: now,
    items: items.flatMap((i) => {
      const product = byId.get(i.product_id);
      if (!product) {
        return [];
      }
      const selectedUnit = i.selected_unit?.trim() || null;
      let priceSnapshot = product.price;
      if (selectedUnit && Array.isArray(product.variants)) {
        const variant = (product.variants as Array<{ unit?: string; price?: number }>).find(
          (v) => v?.unit === selectedUnit,
        );
        if (variant && typeof variant.price === "number") {
          priceSnapshot = new Prisma.Decimal(variant.price);
        }
      }
      const resolvedImage = resolveValidatedProductImage(product.images, {
        selected_image_id: i.selected_image_id,
        selected_image_url: i.selected_image_url,
      });
      return [
        {
          id: "",
          product_id: product.id,
          quantity: Math.max(1, i.quantity),
          selected_unit: selectedUnit,
          selected_image_id: resolvedImage.selected_image_id,
          selected_image_url: resolvedImage.image_url,
          price_snapshot: priceSnapshot,
          created_at: now,
          updated_at: now,
          product: {
            ...product,
            images: product.images ?? [],
          },
        },
      ];
    }),
  };
}