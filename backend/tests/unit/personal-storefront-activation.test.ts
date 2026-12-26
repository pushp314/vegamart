import { Prisma, VendorStatus } from "@prisma/client";
import request from "supertest";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    vendorProfile: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({}),
    },
    user: {
      findUnique: jest.fn(),
    },
  },
}));

jest.mock("../../src/database/cache", () => ({
  cacheService: {
    remember: jest.fn((_ns: string, _key: string, load: () => Promise<unknown>) => load()),
    invalidateNamespace: jest.fn().mockResolvedValue(undefined),
    invalidateEntity: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("../../src/services/audit.service", () => ({
  auditService: { record: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock("../../src/services/token.service", () => ({
  ...jest.requireActual("../../src/services/token.service"),
  verifyAccessToken: jest.fn(),
}));
jest.mock("../../src/repositories/session.repository", () => ({
  findActiveById: jest.fn().mockResolvedValue({ id: "sess-1" }),
}));

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { AUDIT_ACTIONS } from "../../src/constants/auth";
import { cacheService } from "../../src/database/cache";
import { auditService } from "../../src/services/audit.service";
import { adminVendorService } from "../../src/services/admin-vendor.service";
import { enrichVendor, vendorService } from "../../src/services/vendor.service";
import { verifyAccessToken } from "../../src/services/token.service";
import type { VendorRow } from "../../src/repositories/vendor.repository";

const db = prisma as unknown as {
  vendorProfile: {
    findFirst: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
  };
};

const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VENDOR_USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CUSTOMER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const VENDOR_ID = "11111111-1111-4111-8111-111111111111";

const mockReq = { user: { id: ADMIN_ID }, headers: {}, ip: "127.0.0.1" } as unknown as import("express").Request;

function makeVendorRow(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id: VENDOR_ID,
    user_id: VENDOR_USER_ID,
    business_name: "Fresh Organics",
    slug: "fresh-organics",
    description: null,
    category_id: null,
    category: "Vegetables",
    vendor_category: null,
    tags: null,
    logo_url: null,
    banner_url: null,
    address: "Market Road",
    landmark: null,
    city: "Sakti",
    state: "Chhattisgarh",
    country: "India",
    pincode: "495689",
    latitude: 22.0,
    longitude: 82.9,
    delivery_radius_km: 10,
    business_hours: null,
    min_order: new Prisma.Decimal(0),
    delivery_fee: new Prisma.Decimal(0),
    free_delivery_min_order: null,
    provides_delivery: false,
    advance_payment_percentage: new Prisma.Decimal(10),
    delivery_options: [],
    delivery_configs: {},
    estimated_delivery_time: "20-30 mins",
    tax_rate: null,
    banner_urls: [],
    rating: 4.5,
    review_count: 2,
    is_open: true,
    auto_schedule_enabled: false,
    store_schedule: {},
    manual_override_status: null,
    manual_override_until: null,
    is_verified: true,
    is_sponsored: false,
    personal_store_enabled: false,
    sponsored_until: null,
    sponsored_priority: 0,
    status: VendorStatus.APPROVED,
    owner_name: "Vendor Owner",
    phone: "+919876543210",
    rejection_reason: null,
    available_from: null,
    available_to: null,
    roaming: false,
    commission_rate: new Prisma.Decimal(5),
    membership_tier: "basic",
    membership_plan_id: null,
    membership_expires_at: null,
    membership_plan: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe("VEGAMART-006 Admin-controlled personal storefront activation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("authorization & validation", () => {
    it("rejects unauthenticated requests with 401", async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/vendors/${VENDOR_ID}/personal-store`)
        .send({ personal_store_enabled: true });

      expect(res.status).toBe(401);
    });

    it("rejects non-admin roles (vendor / customer) with 403", async () => {
      (verifyAccessToken as jest.Mock).mockReturnValue({
        sub: VENDOR_USER_ID,
        role: "vendor",
        email: "vendor@example.com",
        session_id: "sess-1",
      });

      const vendorRes = await request(app)
        .patch(`/api/v1/admin/vendors/${VENDOR_ID}/personal-store`)
        .set("Authorization", "Bearer vendor-token")
        .send({ personal_store_enabled: true });
      expect(vendorRes.status).toBe(403);

      (verifyAccessToken as jest.Mock).mockReturnValue({
        sub: CUSTOMER_ID,
        role: "customer",
        email: "customer@example.com",
        session_id: "sess-1",
      });
      const customerRes = await request(app)
        .patch(`/api/v1/admin/vendors/${VENDOR_ID}/personal-store`)
        .set("Authorization", "Bearer customer-token")
        .send({ personal_store_enabled: true });
      expect(customerRes.status).toBe(403);
    });

    it("validates vendor_id UUID and boolean personal_store_enabled payload (422)", async () => {
      (verifyAccessToken as jest.Mock).mockReturnValue({
        sub: ADMIN_ID,
        role: "admin",
        email: "admin@example.com",
        session_id: "sess-1",
      });

      const badIdRes = await request(app)
        .patch("/api/v1/admin/vendors/not-a-uuid/personal-store")
        .set("Authorization", "Bearer admin-token")
        .send({ personal_store_enabled: true });
      expect(badIdRes.status).toBe(422);

      const badBodyRes = await request(app)
        .patch(`/api/v1/admin/vendors/${VENDOR_ID}/personal-store`)
        .set("Authorization", "Bearer admin-token")
        .send({ personal_store_enabled: "yes" });
      expect(badBodyRes.status).toBe(422);
    });
  });

  describe("activation, deactivation, cache invalidation & audit logging", () => {
    it("allows admin to enable and disable personal_store_enabled cleanly", async () => {
      db.vendorProfile.findFirst.mockResolvedValue(makeVendorRow({ personal_store_enabled: false }));
      db.vendorProfile.update.mockResolvedValue(makeVendorRow({ personal_store_enabled: true }));

      (verifyAccessToken as jest.Mock).mockReturnValue({
        sub: ADMIN_ID,
        role: "admin",
        email: "admin@example.com",
        session_id: "sess-1",
      });

      const enableRes = await request(app)
        .patch(`/api/v1/admin/vendors/${VENDOR_ID}/personal-store`)
        .set("Authorization", "Bearer admin-token")
        .send({ personal_store_enabled: true });

      expect(enableRes.status).toBe(200);
      expect(enableRes.body.data.personal_store_enabled).toBe(true);
      expect(enableRes.body.data.personal_store_eligible).toBe(true);
      expect(db.vendorProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: VENDOR_ID },
          data: { personal_store_enabled: true },
        }),
      );
      expect(cacheService.invalidateNamespace).toHaveBeenCalledWith("vendor");
      expect(cacheService.invalidateNamespace).toHaveBeenCalledWith("product");
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AUDIT_ACTIONS.VENDOR_PERSONAL_STORE_UPDATED,
          entityId: VENDOR_ID,
        }),
        expect.anything(),
      );

      db.vendorProfile.findFirst.mockResolvedValue(makeVendorRow({ personal_store_enabled: true }));
      db.vendorProfile.update.mockResolvedValue(makeVendorRow({ personal_store_enabled: false }));

      const disableRes = await request(app)
        .patch(`/api/v1/admin/vendors/${VENDOR_ID}/personal-store`)
        .set("Authorization", "Bearer admin-token")
        .send({ personal_store_enabled: false });

      expect(disableRes.status).toBe(200);
      expect(disableRes.body.data.personal_store_enabled).toBe(false);
      expect(disableRes.body.data.personal_store_eligible).toBe(false);
    });

    it("returns 404 when target vendor does not exist", async () => {
      db.vendorProfile.findFirst.mockResolvedValue(null);
      await expect(
        adminVendorService.updatePersonalStore(VENDOR_ID, true, ADMIN_ID, mockReq),
      ).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("public storefront exposure & suspended vendor restrictions", () => {
    it("marks approved vendor with personal_store_enabled=true as eligible", async () => {
      db.vendorProfile.findFirst.mockResolvedValue(
        makeVendorRow({ status: VendorStatus.APPROVED, personal_store_enabled: true }),
      );

      const publicVendor = await vendorService.getById(VENDOR_ID);
      expect(publicVendor.personal_store_enabled).toBe(true);
      expect(publicVendor.personal_store_eligible).toBe(true);
    });

    it("keeps personal_store_eligible=false when personal_store_enabled=false", () => {
      const enriched = enrichVendor(
        makeVendorRow({ status: VendorStatus.APPROVED, personal_store_enabled: false }) as unknown as VendorRow,
      );
      expect(enriched.personal_store_enabled).toBe(false);
      expect(enriched.personal_store_eligible).toBe(false);
    });

    it("keeps suspended vendors restricted (personal_store_eligible=false) even if personal_store_enabled=true", async () => {
      const suspendedRow = makeVendorRow({
        status: VendorStatus.SUSPENDED,
        is_open: false,
        personal_store_enabled: true,
      });
      db.vendorProfile.findFirst.mockResolvedValue(suspendedRow);
      db.vendorProfile.update.mockResolvedValue(suspendedRow);

      const updated = await adminVendorService.updatePersonalStore(
        VENDOR_ID,
        true,
        ADMIN_ID,
        mockReq,
      );

      expect(db.vendorProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { personal_store_enabled: true },
        }),
      );
      expect(updated.status).toBe(VendorStatus.SUSPENDED);
      expect(updated.personal_store_eligible).toBe(false);

      const enrichedSuspended = enrichVendor(suspendedRow as unknown as VendorRow);
      expect(enrichedSuspended.status).toBe(VendorStatus.SUSPENDED);
      expect(enrichedSuspended.is_open).toBe(false);
      expect(enrichedSuspended.personal_store_eligible).toBe(false);
    });
  });
});
