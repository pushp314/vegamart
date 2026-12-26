import type { Request } from "express";
import { VendorStatus, Prisma } from "@prisma/client";

import { AUDIT_ACTIONS } from "../constants/auth";
import { auditService } from "./audit.service";
import { vendorService } from "./vendor.service";
import { vendorCustomCategoryService } from "./vendor-custom-category.service";
import * as productRepo from "../repositories/product.repository";
import {
  upsertInventory,
  findByProductId,
} from "../repositories/inventory.repository";
import { existsById as categoryExists } from "../repositories/category.repository";
import { realtime } from "../realtime/realtime";
import { cacheService } from "../database/cache";
import prisma from "../database/prisma";
import { deleteObject, extractKeyFromUrl } from "../storage/r2.client";
import { ApiError, ConflictError, ForbiddenError } from "../utils/ApiError";
import { dedupeById } from "../utils/category-filter";
import { HttpStatus } from "../utils/httpStatus";
import { uniqueSlug } from "../utils/slug";
import type {
  CreateProductBody,
  CreateReviewBody,
  UpdateProductBody,
} from "../validators/product.validators";

function listCacheKey(query: Record<string, unknown>): string {
  const stable = Object.keys(query)
    .filter((k) => query[k] !== undefined && query[k] !== "")
    .sort()
    .map((k) => `${k}=${String(query[k])}`)
    .join("&");
  return `list:${stable || "all"}`;
}

export const productService = {
  async ensureOwnedProduct(
    productId: string,
    userId: string,
  ): Promise<productRepo.ProductRow> {
    const product = await productRepo.findById(productId);
    if (!product) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Product not found.", {
        code: "NOT_FOUND",
      });
    }
    const vendor = await vendorService.getMyVendor(userId);
    if (vendor.status !== VendorStatus.APPROVED) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        "Vendor must be approved before managing products.",
        {
          code: "VENDOR_NOT_APPROVED",
        },
      );
    }
    if (product.vendor_id !== vendor.id) {
      throw new ForbiddenError("You do not own this product.");
    }
    return product;
  },

  async create(
    userId: string,
    input: CreateProductBody,
    req: Request,
  ): Promise<productRepo.ProductRow> {
    const vendor = await vendorService.getMyVendor(userId);
    if (vendor.status !== VendorStatus.APPROVED) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        "Vendor must be approved before listing products.",
        {
          code: "VENDOR_NOT_APPROVED",
        },
      );
    }

    if (!(await categoryExists(input.category_id))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Category does not exist.", {
        code: "INVALID_CATEGORY",
      });
    }

    const planLimit = vendor.membership_plan?.product_limit ?? 20;
    if (planLimit > 0) {
      const activeCount = await productRepo.countForVendor(vendor.id);
      if (activeCount >= planLimit) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          `Your current membership allows up to ${planLimit} products. Upgrade your membership to list more.`,
          {
            code: "PRODUCT_LIMIT_REACHED",
            details: { limit: String(planLimit), current: String(activeCount) },
          },
        );
      }
    }

    if (input.vendor_custom_category_id) {
      await vendorCustomCategoryService.assertOwnedCategory(
        input.vendor_custom_category_id,
        vendor.id,
      );
    }

    const existingSlugs = await productRepo.listSlugs(vendor.id);
    const slug = uniqueSlug(input.name, existingSlugs);

    const product = await productRepo.createProduct({
      vendor_id: vendor.id,
      category_id: input.category_id,
      subcategory_id: input.subcategory_id ?? null,
      ...(input.vendor_custom_category_id !== undefined
        ? { vendor_custom_category_id: input.vendor_custom_category_id }
        : {}),
      name: input.name.trim(),
      slug,
      description:
        input.description && input.description.trim().length > 0
          ? input.description.replace(/\r\n?/g, "\n")
          : null,
      price: input.price,
      mrp: input.mrp ?? input.price,
      tax_rate: input.tax_rate ?? 0,
      unit: input.unit.trim(),
      variants: input.variants ?? null,
      tag: input.tag ?? null,
      is_active: input.is_active ?? true,
      is_featured: input.is_featured ?? false,
      is_vegetarian: input.is_vegetarian ?? null,
      stock: input.stock ?? 0,
      total_stock: input.stock ?? 0,
      is_available: input.stock !== undefined ? input.stock > 0 : true,
    });

    await upsertInventory({
      product_id: product.id,
      quantity: input.stock ?? 0,
      updated_by: userId,
    }).catch(() => {});

    await cacheService.invalidateNamespace("product");
    if (input.vendor_custom_category_id) {
      await cacheService.invalidateNamespace("vendor");
    }

    realtime.publishShopProductUpdate(product.vendor_id, product.id, {
      stock: product.stock,
      is_available: product.is_available,
    });

    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.PRODUCT_CREATED,
        entityType: "product",
        entityId: product.id,
        newValues: {
          name: product.name,
          slug,
          price: product.price.toFixed(2),
        },
      },
      req,
    );

    return product;
  },

  async update(
    userId: string,
    productId: string,
    input: UpdateProductBody,
    req: Request,
  ): Promise<productRepo.ProductRow> {
    const product = await this.ensureOwnedProduct(productId, userId);

    if (input.category_id && !(await categoryExists(input.category_id))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Category does not exist.", {
        code: "INVALID_CATEGORY",
      });
    }
    if (
      input.subcategory_id !== undefined &&
      input.subcategory_id !== null &&
      !(await categoryExists(input.subcategory_id))
    ) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Subcategory does not exist.", {
        code: "INVALID_SUBCATEGORY",
      });
    }

    const data: Prisma.ProductUncheckedUpdateInput = {};
    if (input.name !== undefined) {
      const trimmedName = input.name.trim();
      data.name = trimmedName;
      if (trimmedName !== product.name) {
        const existingSlugs = await productRepo.listSlugs(
          product.vendor_id,
          product.id,
        );
        data.slug = uniqueSlug(trimmedName, existingSlugs);
      }
    }
    if (input.category_id !== undefined) data.category_id = input.category_id;
    if (input.subcategory_id !== undefined)
      data.subcategory_id = input.subcategory_id;
    if (input.vendor_custom_category_id !== undefined) {
      if (input.vendor_custom_category_id !== null) {
        await vendorCustomCategoryService.assertOwnedCategory(
          input.vendor_custom_category_id,
          product.vendor_id,
        );
      }
      data.vendor_custom_category_id = input.vendor_custom_category_id;
    }
    if (input.description !== undefined)
      data.description =
        input.description && input.description.trim().length > 0
          ? input.description.replace(/\r\n?/g, "\n")
          : null;
    if (input.price !== undefined) data.price = input.price;
    if (input.mrp !== undefined) {
      data.mrp = input.mrp ?? input.price ?? product.price;
    }
    if (input.tax_rate !== undefined) data.tax_rate = input.tax_rate;
    if (input.unit !== undefined) data.unit = input.unit.trim();
    if (input.variants !== undefined)
      data.variants =
        input.variants === null
          ? Prisma.DbNull
          : (input.variants as unknown as Prisma.InputJsonValue);
    if (input.tag !== undefined) data.tag = input.tag || null;
    if (input.is_active !== undefined) data.is_active = input.is_active;
    if (input.is_featured !== undefined) data.is_featured = input.is_featured;
    if (input.is_vegetarian !== undefined)
      data.is_vegetarian = input.is_vegetarian;

    const updated = await prisma.$transaction(async (tx) => {
      if (input.stock !== undefined) {
        const nextStock = Math.max(0, Math.floor(input.stock));
        if (nextStock > product.stock) {
          data.total_stock =
            (product.total_stock ?? 0) + (nextStock - product.stock);
        }
        data.stock = nextStock;
        data.is_available = nextStock > 0;
        const currentInv =
          typeof findByProductId === "function"
            ? await findByProductId(product.id, tx)
            : null;
        const currentReserved = currentInv?.reserved ?? 0;
        await upsertInventory(
          {
            product_id: product.id,
            quantity: nextStock + currentReserved,
            updated_by: userId,
          },
          tx,
        );
      }

      if (Object.keys(data).length > 0) {
        return productRepo.updateProduct(product.id, data, tx);
      }
      return productRepo.findById(product.id, tx);
    });

    await cacheService.invalidateNamespace("product");
    if (
      input.vendor_custom_category_id !== undefined ||
      input.category_id !== undefined ||
      input.is_active !== undefined
    ) {
      await cacheService.invalidateNamespace("vendor");
    }

    if (updated) {
      realtime.publishShopProductUpdate(updated.vendor_id, updated.id, {
        stock: updated.stock,
        is_available: updated.is_available,
      });
    }
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.PRODUCT_UPDATED,
        entityType: "product",
        entityId: product.id,
        newValues: data as Record<string, unknown>,
      },
      req,
    );

    return updated!;
  },

  async remove(userId: string, productId: string, req: Request): Promise<void> {
    const product = await this.ensureOwnedProduct(productId, userId);

    // Cleanup R2 images
    for (const image of product.images) {
      if (image.url) {
        const key = extractKeyFromUrl(image.url);
        if (key) await deleteObject(key).catch(() => {});
      }
    }

    await productRepo.softDelete(productId);
    await cacheService.invalidateNamespace("product");
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.PRODUCT_DELETED,
        entityType: "product",
        entityId: productId,
      },
      req,
    );
  },

  async adminRemove(
    adminUserId: string,
    productId: string,
    req: Request,
  ): Promise<void> {
    const product = await productRepo.findById(productId);
    if (!product) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Product not found.", {
        code: "NOT_FOUND",
      });
    }

    // Cleanup R2 images
    for (const image of product.images) {
      if (image.url) {
        const key = extractKeyFromUrl(image.url);
        if (key) await deleteObject(key).catch(() => {});
      }
    }

    await productRepo.softDelete(productId);
    await cacheService.invalidateNamespace("product");
    await auditService.record(
      {
        userId: adminUserId,
        action: "ADMIN_PRODUCT_DELETED",
        entityType: "product",
        entityId: productId,
      },
      req,
    );
  },

  async list(query: {
    page?: number;
    per_page?: number;
    q?: string;
    city?: string;
    lat?: number;
    lng?: number;
    vendor_id?: string;
    category_id?: string;
    subcategory_id?: string;
    vendor_custom_category_id?: string;
    vendor_category_id?: string;
    vendor_category?: string;
    min_price?: number;
    max_price?: number;
    brand?: string;
    is_vegetarian?: string;
    is_available?: string;
    tag?: string;
    sort?: string;
    vendor_is_open?: string;
  }) {
    const page = Math.max(1, query.page ?? 1);
    const perPage = Math.min(200, Math.max(1, query.per_page ?? 20));
    const hasCoords =
      query.lat !== undefined &&
      query.lng !== undefined &&
      Number.isFinite(query.lat) &&
      Number.isFinite(query.lng);

    const cacheable = !query.q && page <= 5;
    const key = listCacheKey({
      ...query,
      ...(hasCoords
        ? {
            lat: Number(query.lat).toFixed(3),
            lng: Number(query.lng).toFixed(3),
            city: undefined,
          }
        : {}),
      page,
      per_page: perPage,
    });
    const load = () =>
      productRepo.listProducts(
        {
          q: query.q,
          city: query.city,
          lat: query.lat,
          lng: query.lng,
          vendorId: query.vendor_id,
          categoryId: query.category_id,
          subcategoryId: query.subcategory_id,
          ...(query.vendor_custom_category_id !== undefined
            ? { vendorCustomCategoryId: query.vendor_custom_category_id }
            : {}),
          ...(query.vendor_category_id !== undefined ? { vendorCategoryId: query.vendor_category_id } : {}),
          ...(query.vendor_category !== undefined ? { vendorCategory: query.vendor_category } : {}),
          minPrice: query.min_price,
          maxPrice: query.max_price,
          ...(query.brand?.trim() ? { brand: query.brand.trim() } : {}),
          isVegetarian:
            query.is_vegetarian === "true"
              ? true
              : query.is_vegetarian === "false"
                ? false
                : undefined,
          isAvailable:
            query.is_available === "true"
              ? true
              : query.is_available === "false"
                ? false
                : undefined,
          tag: query.tag,
          sort: query.sort,
          vendorIsOpen:
            query.vendor_is_open === "true"
              ? true
              : query.vendor_is_open === "false"
                ? false
                : undefined,
        },
        (page - 1) * perPage,
        perPage
      );

    if (!cacheable) {
      const { rows, total } = await load();
      return { rows: dedupeById(rows), total, page, perPage };
    }

    return cacheService
      .remember<{ rows: productRepo.ProductRow[]; total: number }>(
        "product",
        key,
        async () => {
          const { rows, total } = await load();
          return { rows: dedupeById(rows), total };
        },
      )
      .then((cached) => ({
        rows: dedupeById(cached?.rows ?? []),
        total: cached?.total ?? 0,
        page,
        perPage,
      }));
  },

  async listForHomepage(query: {
    per_page?: number;
    products_per_vendor?: number;
    vendor_is_open?: string;
    city?: string;
    lat?: number;
    lng?: number;
  }) {
    const perPage = Math.min(200, Math.max(1, query.per_page ?? 100));
    const productsPerVendor = Math.min(20, Math.max(1, query.products_per_vendor ?? 10));
    const vendorIsOpen = query.vendor_is_open === "false" ? false : true;

    const { rows, total } = await productRepo.listProductsForHomepage({
      perPage,
      productsPerVendor,
      vendorIsOpen,
      city: query.city,
      lat: query.lat,
      lng: query.lng,
    });

    return { rows, total };
  },

  async listAdmin(query: {
    page?: number;
    per_page?: number;
    q?: string;
    is_active?: string;
    is_featured?: string;
    vendor_id?: string;
  }) {
    const page = Math.max(1, query.page ?? 1);
    const perPage = Math.min(100, Math.max(1, query.per_page ?? 20));
    const { rows, total } = await productRepo.listProductsAdmin(
      {
        q: query.q,
        isActive:
          query.is_active === "true"
            ? true
            : query.is_active === "false"
              ? false
              : undefined,
        isFeatured:
          query.is_featured === "true"
            ? true
            : query.is_featured === "false"
              ? false
              : undefined,
        vendorId: query.vendor_id,
      },
      (page - 1) * perPage,
      perPage,
    );
    return {
      rows: rows.map((p) => ({
        ...p,
        price: Number(p.price),
        mrp: Number(p.mrp),
      })),
      total,
      page,
      perPage,
    };
  },

  async getById(
    productId: string,
    includeInactiveOrOptions:
      | boolean
      | { includeInactive?: boolean; vendorId?: string } = false,
  ): Promise<productRepo.ProductRow> {
    const includeInactive =
      typeof includeInactiveOrOptions === "boolean"
        ? includeInactiveOrOptions
        : Boolean(includeInactiveOrOptions.includeInactive);
    const vendorId =
      typeof includeInactiveOrOptions === "object" && includeInactiveOrOptions !== null
        ? includeInactiveOrOptions.vendorId
        : undefined;

    if (includeInactive) {
      return this.getByIdUncached(productId, true, vendorId);
    }

    if (vendorId) {
      return this.getByIdUncached(productId, false, vendorId);
    }

    const product = await cacheService.remember<productRepo.ProductRow>(
      "product",
      `detail:${productId}`,
      () => this.getByIdUncached(productId, false),
    );
    return product as productRepo.ProductRow;
  },

  async getByIdUncached(
    productId: string,
    includeInactive: boolean,
    vendorId?: string,
  ): Promise<productRepo.ProductRow> {
    const product = await productRepo.findById(productId);
    if (!product) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Product not found.", {
        code: "NOT_FOUND",
      });
    }
    if (vendorId && product.vendor_id !== vendorId) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Product not found in this store.", {
        code: "NOT_FOUND",
      });
    }
    const disallowClosedVendor = !vendorId;
    if (
      !includeInactive &&
      (!product.is_active ||
        !product.is_available ||
        product.vendor?.status !== VendorStatus.APPROVED ||
        (disallowClosedVendor && product.vendor?.is_open === false))
    ) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Product not found.", {
        code: "NOT_FOUND",
      });
    }
    return product;
  },

  async listMyProducts(
    userId: string,
    query: {
      page?: number;
      per_page?: number;
      q?: string;
      include_inactive?: string;
      vendor_custom_category_id?: string;
    },
  ) {
    const vendor = await vendorService.getMyVendor(userId);
    const page = Math.max(1, query.page ?? 1);
    const perPage = Math.min(200, Math.max(1, query.per_page ?? 20));
    const includeInactive = query.include_inactive === "true";
    const { rows, total } = await productRepo.listByVendor(
      vendor.id,
      includeInactive,
      query.q,
      (page - 1) * perPage,
      perPage,
      query.vendor_custom_category_id,
    );
    return { rows, total, page, perPage };
  },

  async addImages(
    userId: string,
    productId: string,
    images: Array<{
      url: string;
      alt_text?: string | null;
      is_primary?: boolean;
    }>,
    req: Request,
  ): Promise<productRepo.ProductRow> {
    await this.ensureOwnedProduct(productId, userId);
    for (const image of images) {
      await productRepo.addImage(productId, image);
    }
    await cacheService.invalidateEntity("product", productId);
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.IMAGE_ADDED,
        entityType: "product",
        entityId: productId,
        newValues: { count: images.length },
      },
      req,
    );
    const product = await productRepo.findById(productId);
    return product!;
  },

  async removeImage(
    userId: string,
    productId: string,
    imageId: string,
    req: Request,
  ): Promise<void> {
    const product = await this.ensureOwnedProduct(productId, userId);
    const image = product.images.find((i) => i.id === imageId);

    const removed = await productRepo.removeImage(productId, imageId);
    if (!removed) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Image not found.", {
        code: "NOT_FOUND",
      });
    }

    if (image?.url) {
      const key = extractKeyFromUrl(image.url);
      if (key) {
        await deleteObject(key).catch(() => {}); // fire and forget
      }
    }

    await cacheService.invalidateEntity("product", productId);
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.IMAGE_REMOVED,
        entityType: "product",
        entityId: productId,
        newValues: { image_id: imageId },
      },
      req,
    );
  },

  async setPrimaryImage(
    userId: string,
    productId: string,
    imageId: string,
    req: Request,
  ): Promise<void> {
    await this.ensureOwnedProduct(productId, userId);
    const ok = await productRepo.setPrimaryImage(productId, imageId);
    if (!ok) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Image not found.", {
        code: "NOT_FOUND",
      });
    }
    await cacheService.invalidateEntity("product", productId);
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.IMAGE_REMOVED,
        entityType: "product",
        entityId: productId,
        newValues: { primary_image_id: imageId },
      },
      req,
    );
  },

  async createReview(
    userId: string,
    productId: string,
    input: CreateReviewBody,
    req: Request,
  ) {
    const product = await productRepo.findById(productId);
    if (!product) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Product not found.", {
        code: "NOT_FOUND",
      });
    }

    const existing = await prisma.review.findFirst({
      where: { user_id: userId, product_id: productId, deleted_at: null },
    });
    if (existing) {
      throw new ConflictError("You have already reviewed this product.");
    }

    const review = await prisma.$transaction(async (tx) => {
      const created = await tx.review.create({
        data: {
          user_id: userId,
          product_id: productId,
          order_id: input.order_id ?? null,
          rating: input.rating,
          title: input.title?.trim() || null,
          comment: input.comment?.trim() || null,
        },
      });

      const agg = await tx.review.aggregate({
        where: { product_id: productId, deleted_at: null },
        _avg: { rating: true },
        _count: { rating: true },
      });

      await tx.product.update({
        where: { id: productId },
        data: {
          rating: agg._avg.rating ?? 0,
          review_count: agg._count.rating,
        },
      });

      return created;
    });

    await cacheService.invalidateEntity("product", productId);
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.REVIEW_CREATED,
        entityType: "product",
        entityId: productId,
        newValues: { rating: input.rating },
      },
      req,
    );

    return review;
  },
};
