import prisma from "../database/prisma";
import type { Request } from "express";
import { VendorStatus } from "@prisma/client";

import { AUDIT_ACTIONS } from "../constants/auth";
import { auditService } from "./audit.service";
import { membershipPlanService } from "./membership-plan.service";
import { listVendorEarningsRecent } from "./earning.service";
import * as vendorRepo from "../repositories/vendor.repository";
import * as userRepo from "../repositories/user.repository";
import * as sessionRepo from "../repositories/session.repository";
import * as refreshTokenRepo from "../repositories/refresh-token.repository";
import { cacheService } from "../database/cache";
import { ApiError } from "../utils/ApiError";
import { resolveVendorCategoryAssignment } from "../utils/category-filter";
import { HttpStatus } from "../utils/httpStatus";

interface KycDocuments {
  document_type?: string | null;
  document_number?: string | null;
  fssai_license?: string | null;
  gst_number?: string | null;
}

export const adminVendorService = {
  async list(query: {
    page?: number;
    per_page?: number;
    q?: string;
    city?: string;
    category?: string;
    status?: VendorStatus;
    is_open?: string;
    roaming?: string;
  }) {
    const page = Math.max(1, query.page ?? 1);
    const perPage = Math.min(100, Math.max(1, query.per_page ?? 20));
    const { rows, total } = await vendorRepo.listVendorsAdmin(
      {
        q: query.q,
        city: query.city,
        category: query.category,
        status: query.status,
        includeAll: true,
        isOpen: query.is_open === "true" ? true : query.is_open === "false" ? false : undefined,
        roaming: query.roaming === "true" ? true : query.roaming === "false" ? false : undefined,
      },
      (page - 1) * perPage,
      perPage
    );
    const serialized = rows.map((v) => {
      const { user, ...vendor } = v;
      const kyc_records = user?.kyc_records ?? [];
      const kyc = kyc_records.length > 0 ? kyc_records[0] : null;
      const docs = (kyc?.documents ?? {}) as KycDocuments;
      return {
        ...vendor,
        user: user
          ? {
              id: user.id,
              name: user.name,
              email: user.email,
              phone: user.phone,
            }
          : null,
        kyc: kyc
          ? {
              status: kyc.status.toLowerCase(),
              document_type: docs.document_type ?? null,
              document_number: docs.document_number ?? null,
              fssai_license: docs.fssai_license ?? null,
              gst_number: docs.gst_number ?? null,
            }
          : null,
        status: vendor.status.toLowerCase(),
        vendor_type: vendor.roaming ? "roaming" : "shop",
      };
    });
    return { rows: serialized, total, page, perPage };
  },

  async getById(id: string) {
    const detail = await vendorRepo.getVendorDetail(id);
    if (!detail) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }
    const stats = await vendorRepo.getVendorStats(id);
    return { vendor: detail, stats };
  },

  async review(adminUserId: string, vendorId: string, decision: "approve" | "reject", reason: string | null, req: Request) {
    const vendor = await vendorRepo.findById(vendorId);
    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }
    const updated = await vendorRepo.updateVendor(vendorId, {
      status: decision === "approve" ? "APPROVED" : "REJECTED",
      is_verified: decision === "approve",
      ...(decision === "reject" ? { rejection_reason: reason } : { rejection_reason: null }),
    });
    // Sync KYC record state so vendor KYCReviewModal reflects the admin decision.
    if (typeof (prisma as any).kycRecord?.updateMany === "function") {
      await (prisma as any).kycRecord.updateMany({
        where: { entity_type: "VENDOR", entity_id: vendorId },
        data: {
          status: decision === "approve" ? "APPROVED" : "REJECTED",
          verified_by: adminUserId,
          verified_at: new Date(),
          rejection_reason: decision === "reject" ? reason : null,
        },
      }).catch(() => {});
    }
    await cacheService.invalidateNamespace("vendor");
    await auditService.record(
      {
        userId: adminUserId,
        action: decision === "approve" ? AUDIT_ACTIONS.VENDOR_APPROVED : AUDIT_ACTIONS.VENDOR_REJECTED,
        entityType: "vendor",
        entityId: vendorId,
        newValues: { reason },
      },
      req
    );
    return updated;
  },

  async suspend(adminUserId: string, vendorId: string, reason: string | null, req: Request) {
    const vendor = await vendorRepo.findById(vendorId);
    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }
    const updated = await vendorRepo.updateVendor(vendorId, {
      status: "SUSPENDED",
      is_open: false,
      rejection_reason: reason,
    });
    await cacheService.invalidateNamespace("vendor");
    await auditService.record(
      { userId: adminUserId, action: AUDIT_ACTIONS.VENDOR_SUSPENDED, entityType: "vendor", entityId: vendorId, newValues: { reason } },
      req
    );
    return updated;
  },

  async restore(adminUserId: string, vendorId: string, req: Request) {
    const vendor = await vendorRepo.findById(vendorId);
    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }
    const updated = await vendorRepo.restore(vendorId);
    await cacheService.invalidateNamespace("vendor");
    await auditService.record(
      { userId: adminUserId, action: AUDIT_ACTIONS.VENDOR_RESTORED, entityType: "vendor", entityId: vendorId },
      req
    );
    return updated;
  },

  async remove(adminUserId: string, vendorId: string, req: Request) {
    const vendor = await vendorRepo.findById(vendorId);
    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }
    const userId = vendor.user_id;

    await vendorRepo.updateVendor(vendorId, {
      status: "SUSPENDED",
      is_open: false,
    });
    await vendorRepo.softDelete(vendorId);

    await userRepo.softDelete(userId);
    await sessionRepo.revokeAllForUser(userId);
    await refreshTokenRepo.revokeAllForUser(userId);

    await cacheService.invalidateNamespace("vendor");
    await cacheService.invalidateNamespace("product");

    await auditService.record(
      {
        userId: adminUserId,
        action: AUDIT_ACTIONS.VENDOR_DELETED,
        entityType: "vendor",
        entityId: vendorId,
        newValues: { user_id: userId, business_name: vendor.business_name },
      },
      req
    );

    return { success: true };
  },

  async earnings(vendorId: string, monthFilter?: string) {
    const [vendor, rows, transactions] = await Promise.all([
      prisma.vendorProfile.findUnique({
        where: { id: vendorId },
        select: { commission_rate: true, business_name: true },
      }),
      vendorRepo.getVendorStats(vendorId, monthFilter),
      listVendorEarningsRecent(vendorId, 25),
    ]);

    return {
      ...rows,
      commission_rate: vendor?.commission_rate?.toNumber() ?? 0,
      today_earnings: Math.round(rows.today_earnings.toNumber() * 100) / 100,
      weekly_earnings: Math.round(rows.weekly_earnings.toNumber() * 100) / 100,
      monthly_earnings: Math.round(rows.monthly_earnings.toNumber() * 100) / 100,
      total_commission: Math.round(Math.max(0, rows.item_revenue.toNumber() - rows.gross_earnings.toNumber()) * 100) / 100,
      total_payout: Math.round(rows.total_earnings.toNumber() * 100) / 100,
      total_refunds: Math.round(rows.refunded_earnings.toNumber() * 100) / 100,
      pending_payout: Math.round(rows.pending_earnings.toNumber() * 100) / 100,
      transactions,
    };
  },
  async updateCommission(
    vendorId: string,
    commissionRate: number,
    adminId: string,
    req: Request
  ) {
    const vendor = await prisma.vendorProfile.findUnique({
      where: { id: vendorId },
    });
    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }

    const updated = await prisma.vendorProfile.update({
      where: { id: vendorId },
      data: { commission_rate: commissionRate },
    });

    await cacheService.invalidateNamespace("vendor");
    await cacheService.invalidateNamespace("product");

    await auditService.record(
      {
        userId: adminId,
        action: "VENDOR_COMMISSION_UPDATED",
        entityType: "vendor",
        entityId: vendorId,
        newValues: {
          commission_rate: updated.commission_rate,
        },
      },
      req
    );

    return updated;
  },
  async updateMembership(
    vendorId: string,
    input: {
      membership_plan_id?: string | null;
      commission_rate?: number | null;
      membership_tier?: string | null;
      membership_expires_at?: string | null;
      category_id?: string | null;
      category?: string | null;
    },
    adminId: string,
    req: Request
  ) {
    const vendor = await prisma.vendorProfile.findUnique({
      where: { id: vendorId },
      include: { user: true },
    });
    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }

    let updated = await membershipPlanService.applyPlanToVendor(vendorId, input.membership_plan_id, {
      membership_expires_at: input.membership_expires_at,
      commission_rate: input.commission_rate,
      membership_tier: input.membership_tier,
    });

    if (input.category_id !== undefined || input.category !== undefined) {
      const assignment = await resolveVendorCategoryAssignment({
        category_id: input.category_id,
        category: input.category,
      });
      updated = await prisma.vendorProfile.update({
        where: { id: vendorId },
        data: {
          category_id: assignment.category_id,
          category: assignment.category,
        },
        include: { membership_plan: true },
      }) as typeof updated;
    }

    await cacheService.invalidateNamespace("vendor");
    await cacheService.invalidateNamespace("product");
    await cacheService.invalidateNamespace("category");

    await auditService.record(
      {
        userId: adminId,
        action: "VENDOR_MEMBERSHIP_UPDATED",
        entityType: "vendor",
        entityId: vendorId,
        newValues: {
          membership_plan_id: updated.membership_plan_id,
          membership_tier: updated.membership_tier,
          commission_rate: updated.commission_rate,
          membership_expires_at: updated.membership_expires_at,
          ...(input.category_id !== undefined || input.category !== undefined
            ? { category_id: updated.category_id, category: updated.category }
            : {}),
        }
      },
      req
    );

    return updated;
  },
  async updatePromotion(
    vendorId: string,
    isSponsored: boolean,
    sponsoredUntil: Date | null | undefined,
    sponsoredPriority: number | undefined,
    adminId: string,
    req: Request
  ) {
    const vendor = await prisma.vendorProfile.findUnique({
      where: { id: vendorId },
    });
    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }

    const updated = await prisma.vendorProfile.update({
      where: { id: vendorId },
      data: {
        is_sponsored: isSponsored,
        sponsored_until: isSponsored ? (sponsoredUntil ?? null) : null,
        sponsored_priority: isSponsored ? (sponsoredPriority ?? 0) : 0,
      },
      select: { id: true, business_name: true, is_sponsored: true, sponsored_until: true, sponsored_priority: true },
    });

    await auditService.record(
      {
        userId: adminId,
        action: isSponsored ? "VENDOR_PROMOTED" : "VENDOR_UNPROMOTED",
        entityType: "vendor",
        entityId: vendorId,
        newValues: { is_sponsored: updated.is_sponsored, sponsored_until: updated.sponsored_until, sponsored_priority: updated.sponsored_priority },
      },
      req
    );

    return updated;
  },

  async updatePersonalStore(
    vendorId: string,
    personalStoreEnabled: boolean,
    adminId: string,
    req: Request,
  ) {
    const vendor = await vendorRepo.findById(vendorId);
    if (!vendor) {
      throw new ApiError(HttpStatus.NOT_FOUND, "Vendor not found.", { code: "NOT_FOUND" });
    }

    const updated = await vendorRepo.updateVendor(vendorId, {
      personal_store_enabled: personalStoreEnabled,
    });

    await cacheService.invalidateNamespace("vendor");
    await cacheService.invalidateNamespace("product");

    await auditService.record(
      {
        userId: adminId,
        action: AUDIT_ACTIONS.VENDOR_PERSONAL_STORE_UPDATED,
        entityType: "vendor",
        entityId: vendorId,
        oldValues: { personal_store_enabled: Boolean(vendor.personal_store_enabled) },
        newValues: {
          personal_store_enabled: Boolean(updated.personal_store_enabled),
          status: updated.status,
        },
      },
      req,
    );

    return {
      ...updated,
      personal_store_eligible:
        updated.status === VendorStatus.APPROVED && Boolean(updated.personal_store_enabled),
    };
  },
};
// Trigger IDE TS Server refresh
