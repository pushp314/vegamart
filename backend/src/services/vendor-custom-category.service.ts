import type { Request } from "express";
import { VendorStatus } from "@prisma/client";

import { AUDIT_ACTIONS } from "../constants/auth";
import { cacheService } from "../database/cache";
import * as vendorRepo from "../repositories/vendor.repository";
import * as customCatRepo from "../repositories/vendor-custom-category.repository";
import { deleteObject, extractKeyFromUrl } from "../storage/r2.client";
import { ApiError, ConflictError, ForbiddenError, NotFoundError } from "../utils/ApiError";
import { HttpStatus } from "../utils/httpStatus";
import { auditService } from "./audit.service";
import { vendorService } from "./vendor.service";

export const vendorCustomCategoryService = {
  async listMine(userId: string) {
    const vendor = await vendorService.getMyVendor(userId);
    return customCatRepo.listByVendor(vendor.id, { activeProductsOnly: false });
  },

  async listPublicForVendor(vendorId: string) {
    const vendor = await vendorRepo.findById(vendorId);
    if (!vendor || vendor.status !== VendorStatus.APPROVED) {
      throw new NotFoundError("Vendor not found.");
    }
    return cacheService.remember<customCatRepo.VendorCustomCategoryRow[]>(
      "vendor",
      `custom_cats:${vendorId}`,
      () => customCatRepo.listByVendor(vendorId, { activeProductsOnly: true }),
    );
  },

  async assertOwnedCategory(categoryId: string, vendorId: string) {
    const existing = await customCatRepo.findById(categoryId);
    if (!existing) {
      throw new NotFoundError("Custom category not found.");
    }
    if (existing.vendor_id !== vendorId) {
      throw new ForbiddenError("You can only manage custom categories owned by your store.");
    }
    return existing;
  },

  async create(
    userId: string,
    input: { name: string; image_url?: string | null },
    req: Request,
  ) {
    const vendor = await vendorService.getMyVendor(userId);
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Category name is required.", {
        code: "VALIDATION_ERROR",
      });
    }

    const dup = await customCatRepo.findByVendorAndName(vendor.id, trimmedName);
    if (dup) {
      throw new ConflictError(`You already have a category named "${dup.name}".`);
    }

    const created = await customCatRepo.createCustomCategory({
      vendor_id: vendor.id,
      name: trimmedName,
      image_url: input.image_url?.trim() || null,
    });

    await cacheService.invalidateNamespace("vendor");
    await cacheService.invalidateNamespace("product");
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.CATEGORY_CREATED,
        entityType: "vendor_custom_category",
        entityId: created.id,
        newValues: { vendor_id: vendor.id, name: created.name },
      },
      req,
    );

    return created;
  },

  async update(
    userId: string,
    categoryId: string,
    input: { name?: string; image_url?: string | null },
    req: Request,
  ) {
    const vendor = await vendorService.getMyVendor(userId);
    const existing = await this.assertOwnedCategory(categoryId, vendor.id);

    const data: { name?: string; image_url?: string | null } = {};
    if (input.name !== undefined) {
      const trimmedName = input.name.trim();
      if (!trimmedName) {
        throw new ApiError(HttpStatus.BAD_REQUEST, "Category name cannot be empty.", {
          code: "VALIDATION_ERROR",
        });
      }
      const dup = await customCatRepo.findByVendorAndName(vendor.id, trimmedName, categoryId);
      if (dup) {
        throw new ConflictError(`You already have a category named "${dup.name}".`);
      }
      data.name = trimmedName;
    }

    if (input.image_url !== undefined) {
      const nextUrl = input.image_url?.trim() || null;
      if (existing.image_url && existing.image_url !== nextUrl) {
        const key = extractKeyFromUrl(existing.image_url);
        if (key) await deleteObject(key).catch(() => {});
      }
      data.image_url = nextUrl;
    }

    if (Object.keys(data).length === 0) {
      return existing;
    }

    const updated = await customCatRepo.updateCustomCategory(categoryId, data);

    await cacheService.invalidateNamespace("vendor");
    await cacheService.invalidateNamespace("product");
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.CATEGORY_UPDATED,
        entityType: "vendor_custom_category",
        entityId: categoryId,
        newValues: data,
      },
      req,
    );

    return updated;
  },

  async remove(userId: string, categoryId: string, req: Request) {
    const vendor = await vendorService.getMyVendor(userId);
    const existing = await this.assertOwnedCategory(categoryId, vendor.id);

    await customCatRepo.deleteCustomCategorySafe(categoryId, vendor.id);

    if (existing.image_url) {
      const key = extractKeyFromUrl(existing.image_url);
      if (key) await deleteObject(key).catch(() => {});
    }

    await cacheService.invalidateNamespace("vendor");
    await cacheService.invalidateNamespace("product");
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.CATEGORY_DELETED,
        entityType: "vendor_custom_category",
        entityId: categoryId,
        oldValues: { name: existing.name },
      },
      req,
    );
  },
};
