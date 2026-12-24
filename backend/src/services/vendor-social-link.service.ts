import type { Request } from "express";
import { VendorStatus } from "@prisma/client";

import { AUDIT_ACTIONS } from "../constants/auth";
import { cacheService } from "../database/cache";
import * as vendorRepo from "../repositories/vendor.repository";
import * as socialLinkRepo from "../repositories/vendor-social-link.repository";
import { ApiError, ForbiddenError, NotFoundError } from "../utils/ApiError";
import { HttpStatus } from "../utils/httpStatus";
import {
  normalizeAndValidateSocialUrl,
  type CreateVendorSocialLinkBody,
  type SocialPlatform,
  type UpdateVendorSocialLinkBody,
} from "../validators/vendor-social-link.validators";
import { auditService } from "./audit.service";
import { vendorService } from "./vendor.service";

export const vendorSocialLinkService = {
  async listMine(userId: string) {
    const vendor = await vendorService.getMyVendor(userId);
    return socialLinkRepo.listByVendor(vendor.id, { activeOnly: false });
  },

  async listPublicForVendor(vendorId: string) {
    const vendor = await vendorRepo.findById(vendorId);
    if (!vendor || vendor.status !== VendorStatus.APPROVED) {
      throw new NotFoundError("Vendor not found.");
    }
    return cacheService.remember<socialLinkRepo.VendorSocialLinkRow[]>(
      "vendor",
      `social_links:${vendorId}`,
      () => socialLinkRepo.listByVendor(vendorId, { activeOnly: true }),
    );
  },

  async assertOwnedLink(linkId: string, vendorId: string) {
    const existing = await socialLinkRepo.findById(linkId);
    if (!existing) {
      throw new NotFoundError("Social link not found.");
    }
    if (existing.vendor_id !== vendorId) {
      throw new ForbiddenError("You can only manage social links owned by your store.");
    }
    return existing;
  },

  async create(userId: string, input: CreateVendorSocialLinkBody, req: Request) {
    const vendor = await vendorService.getMyVendor(userId);
    const validatedUrl = normalizeAndValidateSocialUrl(input.url, input.platform);
    if (!validatedUrl.ok) {
      throw new ApiError(HttpStatus.BAD_REQUEST, validatedUrl.message, {
        code: "VALIDATION_ERROR",
      });
    }

    const sortOrder =
      input.sort_order !== undefined
        ? input.sort_order
        : await socialLinkRepo.getNextSortOrder(vendor.id);

    const created = await socialLinkRepo.createSocialLink({
      vendor_id: vendor.id,
      platform: input.platform,
      icon: input.icon ?? null,
      label: input.label?.trim() || null,
      url: validatedUrl.url,
      is_active: input.is_active ?? true,
      sort_order: sortOrder,
    });

    await cacheService.invalidateNamespace("vendor");
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.VENDOR_SOCIAL_LINK_CREATED,
        entityType: "vendor_social_link",
        entityId: created.id,
        newValues: {
          vendor_id: vendor.id,
          platform: created.platform,
          icon: created.icon,
          url: created.url,
          is_active: created.is_active,
        },
      },
      req,
    );

    return created;
  },

  async update(
    userId: string,
    linkId: string,
    input: UpdateVendorSocialLinkBody,
    req: Request,
  ) {
    const vendor = await vendorService.getMyVendor(userId);
    const existing = await this.assertOwnedLink(linkId, vendor.id);

    const nextPlatform = (input.platform ?? existing.platform) as SocialPlatform;
    const rawNextUrl = input.url ?? existing.url;
    const validatedUrl = normalizeAndValidateSocialUrl(rawNextUrl, nextPlatform);
    if (!validatedUrl.ok) {
      throw new ApiError(HttpStatus.BAD_REQUEST, validatedUrl.message, {
        code: "VALIDATION_ERROR",
      });
    }

    const data: {
      platform?: string;
      icon?: string | null;
      label?: string | null;
      url?: string;
      is_active?: boolean;
      sort_order?: number;
    } = {};

    if (input.platform !== undefined) data.platform = input.platform;
    if (input.icon !== undefined) data.icon = input.icon ?? null;
    if (input.label !== undefined) data.label = input.label?.trim() || null;
    if (input.url !== undefined || input.platform !== undefined) {
      data.url = validatedUrl.url;
    }
    if (input.is_active !== undefined) data.is_active = input.is_active;
    if (input.sort_order !== undefined) data.sort_order = input.sort_order;

    const updated = await socialLinkRepo.updateSocialLink(linkId, data);

    await cacheService.invalidateNamespace("vendor");
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.VENDOR_SOCIAL_LINK_UPDATED,
        entityType: "vendor_social_link",
        entityId: linkId,
        oldValues: {
          platform: existing.platform,
          icon: existing.icon,
          label: existing.label,
          url: existing.url,
          is_active: existing.is_active,
          sort_order: existing.sort_order,
        },
        newValues: data,
      },
      req,
    );

    return updated;
  },

  async reorder(userId: string, linkIds: string[], req: Request) {
    const vendor = await vendorService.getMyVendor(userId);
    const uniqueIds = Array.from(new Set(linkIds));

    // Verify ownership of every link ID before updating sort_order
    for (const id of uniqueIds) {
      await this.assertOwnedLink(id, vendor.id);
    }

    const existingLinks = await socialLinkRepo.listByVendor(vendor.id);
    const remainderIds = existingLinks
      .map((l) => l.id)
      .filter((id) => !uniqueIds.includes(id));

    const updatedList = await socialLinkRepo.reorderSocialLinks(vendor.id, [
      ...uniqueIds,
      ...remainderIds,
    ]);

    await cacheService.invalidateNamespace("vendor");
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.VENDOR_SOCIAL_LINK_UPDATED,
        entityType: "vendor_social_link",
        entityId: vendor.id,
        newValues: { reordered_ids: uniqueIds },
      },
      req,
    );

    return updatedList;
  },

  async remove(userId: string, linkId: string, req: Request) {
    const vendor = await vendorService.getMyVendor(userId);
    const existing = await this.assertOwnedLink(linkId, vendor.id);

    await socialLinkRepo.deleteSocialLink(linkId);
    await cacheService.invalidateNamespace("vendor");
    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.VENDOR_SOCIAL_LINK_DELETED,
        entityType: "vendor_social_link",
        entityId: linkId,
        oldValues: {
          vendor_id: vendor.id,
          platform: existing.platform,
          url: existing.url,
        },
      },
      req,
    );
  },
};
