import { Prisma, VendorStatus } from "@prisma/client";
import request from "supertest";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    vendorProfile: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    vendorCustomCategory: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    product: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      count: jest.fn(),
    },
    category: {
      count: jest.fn(),
      findFirst: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(),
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

jest.mock("../../src/storage/r2.client", () => ({
  extractKeyFromUrl: jest.fn((url: string) =>
    url.includes("categories/") ? url.split(".com/")[1] ?? null : null,
  ),
  deleteObject: jest.fn().mockResolvedValue(undefined),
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
import { cacheService } from "../../src/database/cache";
import * as customCatRepo from "../../src/repositories/vendor-custom-category.repository";
import * as productRepo from "../../src/repositories/product.repository";
import { productService } from "../../src/services/product.service";
import { vendorCustomCategoryService } from "../../src/services/vendor-custom-category.service";
import { deleteObject } from "../../src/storage/r2.client";
import { verifyAccessToken } from "../../src/services/token.service";

const db = prisma as unknown as {
  vendorProfile: { findUnique: jest.Mock; findFirst: jest.Mock };
  vendorCustomCategory: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    findFirst: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  product: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    findFirst: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    updateMany: jest.Mock;
    count: jest.Mock;
  };
  category: { count: jest.Mock; findFirst: jest.Mock };
  user: { findUnique: jest.Mock };
  $transaction: jest.Mock;
};

const VENDOR_A_ID = "11111111-1111-4111-8111-111111111111";
const VENDOR_B_ID = "22222222-2222-4222-8222-222222222222";
const USER_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MKT_CAT_ID = "33333333-3333-4333-8333-333333333333";
const CUSTOM_CAT_A1_ID = "44444444-4444-4444-8444-444444444441";
const CUSTOM_CAT_B1_ID = "55555555-5555-4555-8555-555555555551";
const PRODUCT_A1_ID = "66666666-6666-4666-8666-666666666661";

const mockReq = { user: { id: USER_A_ID }, headers: {}, ip: "127.0.0.1" } as unknown as import("express").Request;
const mockReqB = { user: { id: USER_B_ID }, headers: {}, ip: "127.0.0.1" } as unknown as import("express").Request;

function makeVendor(vendorId: string, userId: string, status: VendorStatus = VendorStatus.APPROVED) {
  return {
    id: vendorId,
    user_id: userId,
    business_name: vendorId === VENDOR_A_ID ? "Vendor A Fresh" : "Vendor B Bistro",
    slug: vendorId === VENDOR_A_ID ? "vendor-a-fresh" : "vendor-b-bistro",
    category_id: MKT_CAT_ID,
    category: "Vegetables",
    vendor_category: { id: MKT_CAT_ID, name: "Vegetables", slug: "vegetables", parent_id: null },
    tags: null,
    description: null,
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
    status,
    is_open: true,
    is_verified: true,
    rating: new Prisma.Decimal(4.5),
    review_count: 2,
    deleted_at: null,
    created_at: new Date(),
    updated_at: new Date(),
    user: { id: userId, name: "Owner", email: "owner@example.com", phone: "+919999999999", avatar_url: null },
    banners: [],
  };
}

function makeProductRow(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id: PRODUCT_A1_ID,
    vendor_id: VENDOR_A_ID,
    category_id: MKT_CAT_ID,
    vendor_custom_category_id: CUSTOM_CAT_A1_ID,
    name: "Fresh Mango",
    slug: "fresh-mango",
    description: "Sweet seasonal mangoes",
    price: new Prisma.Decimal(120),
    mrp: new Prisma.Decimal(150),
    tax_rate: new Prisma.Decimal(0),
    unit: "1 kg",
    tag: null,
    variants: null,
    stock: 20,
    is_available: true,
    is_active: true,
    is_vegetarian: true,
    rating: new Prisma.Decimal(0),
    review_count: 0,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    images: [],
    category: { id: MKT_CAT_ID, name: "Vegetables", slug: "vegetables" },
    vendor_custom_category: { id: CUSTOM_CAT_A1_ID, name: "Seasonal Specials", image_url: null },
    vendor: {
      id: VENDOR_A_ID,
      business_name: "Vendor A Fresh",
      slug: "vendor-a-fresh",
      is_open: true,
      provides_delivery: false,
      advance_payment_percentage: new Prisma.Decimal(10),
      delivery_options: [],
    },
    ...overrides,
  };
}

describe("VEGAMART-005 Vendor-specific custom category management", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("vendorCustomCategoryService CRUD & multi-vendor ownership", () => {
    it("creates a vendor custom category with trimmed name and invalidates caches", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.vendorCustomCategory.findFirst.mockResolvedValue(null);
      db.vendorCustomCategory.create.mockResolvedValue({
        id: CUSTOM_CAT_A1_ID,
        vendor_id: VENDOR_A_ID,
        name: "Seasonal Specials",
        image_url: "https://cdn.example.com/categories/seasonal.webp",
        created_at: now,
        updated_at: now,
        _count: { products: 0 },
      });

      const created = await vendorCustomCategoryService.create(
        USER_A_ID,
        {
          name: "  Seasonal Specials  ",
          image_url: "https://cdn.example.com/categories/seasonal.webp",
        },
        mockReq,
      );

      expect(created.vendor_id).toBe(VENDOR_A_ID);
      expect(created.name).toBe("Seasonal Specials");
      expect(cacheService.invalidateNamespace).toHaveBeenCalledWith("vendor");
      expect(cacheService.invalidateNamespace).toHaveBeenCalledWith("product");
    });

    it("allows Vendor B to create a category with the same name as Vendor A independently", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_B_ID, USER_B_ID));
      db.vendorCustomCategory.findFirst.mockResolvedValue(null);
      db.vendorCustomCategory.create.mockResolvedValue({
        id: CUSTOM_CAT_B1_ID,
        vendor_id: VENDOR_B_ID,
        name: "Seasonal Specials",
        image_url: null,
        created_at: now,
        updated_at: now,
        _count: { products: 0 },
      });

      const created = await vendorCustomCategoryService.create(
        USER_B_ID,
        { name: "Seasonal Specials" },
        mockReqB,
      );

      expect(created.vendor_id).toBe(VENDOR_B_ID);
      expect(created.name).toBe("Seasonal Specials");
    });

    it("blocks duplicate category names (case-insensitive) within the same vendor", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.vendorCustomCategory.findFirst.mockResolvedValue({
        id: CUSTOM_CAT_A1_ID,
        vendor_id: VENDOR_A_ID,
        name: "Seasonal Specials",
        image_url: null,
        created_at: now,
        updated_at: now,
      });

      await expect(
        vendorCustomCategoryService.create(USER_A_ID, { name: "seasonal specials" }, mockReq),
      ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });
    });

    it("forbids Vendor A from updating Vendor B custom category", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.vendorCustomCategory.findUnique.mockResolvedValue({
        id: CUSTOM_CAT_B1_ID,
        vendor_id: VENDOR_B_ID,
        name: "Chef Bowls",
        image_url: null,
        created_at: now,
        updated_at: now,
        _count: { products: 3 },
      });

      await expect(
        vendorCustomCategoryService.update(USER_A_ID, CUSTOM_CAT_B1_ID, { name: "Hijacked" }, mockReq),
      ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
      expect(db.vendorCustomCategory.update).not.toHaveBeenCalled();
    });

    it("forbids Vendor A from deleting Vendor B custom category", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.vendorCustomCategory.findUnique.mockResolvedValue({
        id: CUSTOM_CAT_B1_ID,
        vendor_id: VENDOR_B_ID,
        name: "Chef Bowls",
        image_url: null,
        created_at: now,
        updated_at: now,
        _count: { products: 3 },
      });

      await expect(
        vendorCustomCategoryService.remove(USER_A_ID, CUSTOM_CAT_B1_ID, mockReq),
      ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it("safely unlinks products (without deleting them) when deleting an owned category", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.vendorCustomCategory.findUnique.mockResolvedValue({
        id: CUSTOM_CAT_A1_ID,
        vendor_id: VENDOR_A_ID,
        name: "Seasonal Specials",
        image_url: "https://cdn.example.com/categories/old.webp",
        created_at: now,
        updated_at: now,
        _count: { products: 2 },
      });

      const txUpdateMany = jest.fn().mockResolvedValue({ count: 2 });
      const txDelete = jest.fn().mockResolvedValue({ id: CUSTOM_CAT_A1_ID });
      db.$transaction.mockImplementation(
        async (
          fn: (tx: {
            product: { updateMany: jest.Mock };
            vendorCustomCategory: { delete: jest.Mock };
          }) => Promise<unknown>,
        ) =>
          fn({
            product: { updateMany: txUpdateMany },
            vendorCustomCategory: { delete: txDelete },
          }),
      );

      await vendorCustomCategoryService.remove(USER_A_ID, CUSTOM_CAT_A1_ID, mockReq);

      expect(txUpdateMany).toHaveBeenCalledWith({
        where: { vendor_id: VENDOR_A_ID, vendor_custom_category_id: CUSTOM_CAT_A1_ID },
        data: { vendor_custom_category_id: null },
      });
      expect(txDelete).toHaveBeenCalledWith({ where: { id: CUSTOM_CAT_A1_ID } });
      expect(deleteObject).toHaveBeenCalledWith("categories/old.webp");
      expect(cacheService.invalidateNamespace).toHaveBeenCalledWith("vendor");
      expect(cacheService.invalidateNamespace).toHaveBeenCalledWith("product");
    });

    it("throws 404 when requesting public categories of non-existent or non-approved vendor", async () => {
      db.vendorProfile.findFirst.mockResolvedValue(
        makeVendor(VENDOR_A_ID, USER_A_ID, VendorStatus.PENDING),
      );
      await expect(vendorCustomCategoryService.listPublicForVendor(VENDOR_A_ID)).rejects.toMatchObject({
        statusCode: 404,
      });
    });
  });

  describe("productService custom category ownership & filtering", () => {
    it("prevents Vendor A from creating a product linked to Vendor B custom category", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.category.findFirst.mockResolvedValue({ id: MKT_CAT_ID });
      db.vendorCustomCategory.findUnique.mockResolvedValue({
        id: CUSTOM_CAT_B1_ID,
        vendor_id: VENDOR_B_ID,
        name: "Vendor B Only",
        image_url: null,
        created_at: now,
        updated_at: now,
        _count: { products: 0 },
      });

      await expect(
        productService.create(
          USER_A_ID,
          {
            name: "Alphonso Mango",
            price: 120,
            unit: "1 kg",
            stock: 10,
            category_id: MKT_CAT_ID,
            vendor_custom_category_id: CUSTOM_CAT_B1_ID,
          },
          mockReq,
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
      expect(db.product.create).not.toHaveBeenCalled();
    });

    it("allows Vendor A to assign their own custom category on product creation and preserves marketplace category_id", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.category.findFirst.mockResolvedValue({ id: MKT_CAT_ID });
      db.vendorCustomCategory.findUnique.mockResolvedValue({
        id: CUSTOM_CAT_A1_ID,
        vendor_id: VENDOR_A_ID,
        name: "Seasonal Specials",
        image_url: null,
        created_at: now,
        updated_at: now,
        _count: { products: 0 },
      });
      db.product.findMany.mockResolvedValue([]);
      db.product.create.mockResolvedValue(makeProductRow());

      const created = await productService.create(
        USER_A_ID,
        {
          name: "Fresh Mango",
          price: 120,
          unit: "1 kg",
          stock: 20,
          category_id: MKT_CAT_ID,
          vendor_custom_category_id: CUSTOM_CAT_A1_ID,
        },
        mockReq,
      );

      expect(created.category_id).toBe(MKT_CAT_ID);
      expect(created.vendor_custom_category_id).toBe(CUSTOM_CAT_A1_ID);
      expect(created.vendor_custom_category?.name).toBe("Seasonal Specials");
    });

    it("forwards vendorCustomCategoryId in productRepository.listProducts filter", async () => {
      db.product.findMany.mockResolvedValue([makeProductRow()]);
      db.product.count.mockResolvedValue(1);

      const res = await productRepo.listProducts(
        {
          vendorId: VENDOR_A_ID,
          vendorCustomCategoryId: CUSTOM_CAT_A1_ID,
        },
        0,
        20,
      );

      expect(db.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            vendor_id: VENDOR_A_ID,
            vendor_custom_category_id: CUSTOM_CAT_A1_ID,
          }),
          skip: 0,
          take: 20,
        }),
      );
      expect(res.total).toBe(1);
    });
  });

  describe("HTTP API validation, auth & routing", () => {
    it("requires authentication on /vendors/me/custom-categories", async () => {
      const res = await request(app).get("/api/v1/vendors/me/custom-categories");
      expect(res.status).toBe(401);
    });

    it("lists custom categories for authenticated vendor without colliding with /vendors/:vendor_id route", async () => {
      const now = new Date();
      (verifyAccessToken as jest.Mock).mockReturnValue({
        sub: USER_A_ID,
        role: "vendor",
        email: "vendora@example.com",
        session_id: "sess-1",
      });
      db.user.findUnique.mockResolvedValue({
        id: USER_A_ID,
        email: "vendora@example.com",
        role: "vendor",
        is_active: true,
        is_blocked: false,
        vendor_profile: { id: VENDOR_A_ID },
      });
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.vendorCustomCategory.findMany.mockResolvedValue([
        {
          id: CUSTOM_CAT_A1_ID,
          vendor_id: VENDOR_A_ID,
          name: "Seasonal Specials",
          image_url: null,
          created_at: now,
          updated_at: now,
          _count: { products: 4 },
        },
      ]);

      const res = await request(app)
        .get("/api/v1/vendors/me/custom-categories")
        .set("Authorization", "Bearer mock-vendor-a-token");

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].name).toBe("Seasonal Specials");
      expect(res.body.data[0].product_count).toBe(4);
    });

    it("serves public storefront custom categories on GET /vendors/:vendor_id/custom-categories", async () => {
      const now = new Date();
      db.vendorProfile.findFirst.mockResolvedValue(makeVendor(VENDOR_A_ID, USER_A_ID));
      db.vendorCustomCategory.findMany.mockResolvedValue([
        {
          id: CUSTOM_CAT_A1_ID,
          vendor_id: VENDOR_A_ID,
          name: "Seasonal Specials",
          image_url: "https://cdn.example.com/categories/seasonal.webp",
          created_at: now,
          updated_at: now,
          _count: { products: 2 },
        },
      ]);

      const res = await request(app).get(`/api/v1/vendors/${VENDOR_A_ID}/custom-categories`);

      expect(res.status).toBe(200);
      expect(res.body.data[0].name).toBe("Seasonal Specials");
    });

    it("validates vendor_custom_category_id UUID query parameter on GET /products", async () => {
      const badRes = await request(app).get(
        `/api/v1/products?vendor_id=${VENDOR_A_ID}&vendor_custom_category_id=bad-id`,
      );
      expect(badRes.status).toBe(422);

      db.product.findMany.mockResolvedValue([makeProductRow()]);
      db.product.count.mockResolvedValue(1);
      const okRes = await request(app).get(
        `/api/v1/products?vendor_id=${VENDOR_A_ID}&vendor_custom_category_id=${CUSTOM_CAT_A1_ID}`,
      );
      expect(okRes.status).toBe(200);
      expect(okRes.body.data).toHaveLength(1);
      expect(okRes.body.data[0].vendor_custom_category_id).toBe(CUSTOM_CAT_A1_ID);
    });
  });

  describe("vendorCustomCategoryRepository count filtering", () => {
    it("filters product counts to active+available items on storefront when activeProductsOnly is true", async () => {
      db.vendorCustomCategory.findMany.mockResolvedValue([]);
      await customCatRepo.listByVendor(VENDOR_A_ID, { activeProductsOnly: true });
      expect(db.vendorCustomCategory.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { vendor_id: VENDOR_A_ID },
          include: {
            _count: {
              select: {
                products: { where: { deleted_at: null, is_active: true, is_available: true } },
              },
            },
          },
        }),
      );
    });
  });
});
