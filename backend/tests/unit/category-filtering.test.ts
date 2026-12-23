import { Prisma } from "@prisma/client";
import request from "supertest";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    category: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    vendorProfile: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    product: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
  },
}));

jest.mock("../../src/database/cache", () => ({
  cacheService: {
    remember: jest.fn((_ns: string, _key: string, load: () => Promise<unknown>) => load()),
    invalidateNamespace: jest.fn().mockResolvedValue(undefined),
  },
}));

import prisma from "../../src/database/prisma";
import app from "../../src/app";
import * as vendorRepo from "../../src/repositories/vendor.repository";
import * as productRepo from "../../src/repositories/product.repository";
import * as categoryRepo from "../../src/repositories/category.repository";
import { vendorService, enrichVendor } from "../../src/services/vendor.service";
import { resolveVendorCategoryAssignment } from "../../src/utils/category-filter";

const db = prisma as unknown as {
  category: { findFirst: jest.Mock; findMany: jest.Mock };
  vendorProfile: {
    findMany: jest.Mock;
    count: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
    updateMany: jest.Mock;
  };
  product: { findMany: jest.Mock; count: jest.Mock };
};

const CAT_FAST_FOOD_ID = "11111111-1111-1111-1111-111111111111";
const CAT_MOBILE_ID = "22222222-2222-2222-2222-222222222222";
const CAT_VEG_ID = "33333333-3333-3333-3333-333333333333";
const CAT_SUB_SNACKS_ID = "44444444-4444-4444-4444-444444444444";

function makeVendorRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "v1",
    user_id: "u1",
    business_name: "Fast Food Hub",
    slug: "fast-food-hub",
    category_id: CAT_FAST_FOOD_ID,
    category: "Fast Food",
    vendor_category: {
      id: CAT_FAST_FOOD_ID,
      name: "Fast Food",
      slug: "fast-food",
      parent_id: null,
    },
    tags: null,
    description: null,
    logo_url: null,
    banner_url: null,
    address: "Main Road",
    landmark: null,
    city: "Sakti",
    state: "Chhattisgarh",
    country: "India",
    pincode: "495689",
    latitude: 21.9588,
    longitude: 82.9588,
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
    review_count: 3,
    is_open: true,
    auto_schedule_enabled: false,
    store_schedule: {},
    manual_override_status: null,
    manual_override_until: null,
    is_verified: true,
    is_sponsored: false,
    sponsored_until: null,
    sponsored_priority: 0,
    status: "APPROVED",
    owner_name: null,
    phone: null,
    rejection_reason: null,
    available_from: null,
    available_to: null,
    roaming: false,
    commission_rate: new Prisma.Decimal(5),
    membership_tier: "basic",
    membership_plan_id: null,
    membership_expires_at: null,
    membership_plan: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

function makeProductRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    vendor_id: "v1",
    category_id: CAT_FAST_FOOD_ID,
    subcategory_id: null,
    name: "Burger",
    slug: "burger",
    description: null,
    price: new Prisma.Decimal(80),
    mrp: new Prisma.Decimal(100),
    unit: "1 pc",
    variants: null,
    tag: null,
    tax_rate: new Prisma.Decimal(0),
    is_active: true,
    is_featured: false,
    is_vegetarian: true,
    rating: 4.4,
    review_count: 2,
    stock: 10,
    total_stock: 10,
    is_available: true,
    created_at: new Date(),
    updated_at: new Date(),
    images: [],
    vendor: {
      id: "v1",
      business_name: "Fast Food Hub",
      category_id: CAT_FAST_FOOD_ID,
      category: "Fast Food",
      vendor_category: {
        id: CAT_FAST_FOOD_ID,
        name: "Fast Food",
        slug: "fast-food",
        parent_id: null,
      },
      logo_url: null,
      status: "APPROVED",
      is_sponsored: false,
      free_delivery_min_order: null,
      is_open: true,
      auto_schedule_enabled: false,
      store_schedule: {},
      manual_override_status: null,
      manual_override_until: null,
      provides_delivery: false,
      city: "Sakti",
      state: "Chhattisgarh",
      latitude: 21.9588,
      longitude: 82.9588,
      delivery_radius_km: 10,
    },
    ...overrides,
  };
}

describe("VEGAMART-001 marketplace category filtering & data integrity", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("filters vendors by category_id FK and legacy text fallback, preserving search & city", async () => {
    db.category.findFirst.mockResolvedValue({
      id: CAT_FAST_FOOD_ID,
      name: "Fast Food",
      slug: "fast-food",
      children: [{ id: CAT_SUB_SNACKS_ID, name: "Quick Bites", slug: "quick-bites" }],
    });
    const vendorA = makeVendorRow({ id: "v-a", business_name: "Vendor A", category: "Fast Food" });
    db.vendorProfile.findMany.mockResolvedValue([vendorA, vendorA]); // intentional duplicate
    db.vendorProfile.count.mockResolvedValue(1);

    const res = await vendorRepo.listVendors(
      { category_id: CAT_FAST_FOOD_ID, q: "Vendor", city: "Sakti" },
      0,
      20
    );

    const callWhere = db.vendorProfile.findMany.mock.calls[0][0].where;
    expect(callWhere.products).toBeUndefined();
    expect(callWhere.AND).toEqual(
      expect.arrayContaining([
        {
          OR: [
            { category_id: { in: [CAT_FAST_FOOD_ID, CAT_SUB_SNACKS_ID] } },
            {
              category_id: null,
              OR: [
                { category: { equals: "Fast Food", mode: "insensitive" } },
                { category: { equals: "fast-food", mode: "insensitive" } },
                { category: { equals: "Quick Bites", mode: "insensitive" } },
                { category: { equals: "quick-bites", mode: "insensitive" } },
              ],
            },
          ],
        },
        expect.objectContaining({ OR: expect.any(Array) }),
      ])
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]!.id).toBe("v-a");
  });

  it("returns empty list when filtering vendors by a non-existent category_id", async () => {
    db.category.findFirst.mockResolvedValue(null);

    const res = await vendorRepo.listVendors({ category_id: CAT_MOBILE_ID }, 0, 20);

    expect(res).toEqual({ rows: [], total: 0 });
    expect(db.vendorProfile.findMany).not.toHaveBeenCalled();
  });

  it("ignores category filter when category='all' and includes unmatched legacy Vendor D", async () => {
    const vendorA = makeVendorRow({ id: "v-a", category_id: CAT_FAST_FOOD_ID, category: "Fast Food" });
    const vendorD = makeVendorRow({
      id: "v-d",
      business_name: "Vendor D Legacy",
      category_id: null,
      category: "Legacy Misc",
      vendor_category: null,
    });
    db.vendorProfile.findMany.mockResolvedValue([vendorA, vendorD]);
    db.vendorProfile.count.mockResolvedValue(2);

    const res = await vendorRepo.listVendors({ category: "all" }, 0, 20);

    const callWhere = db.vendorProfile.findMany.mock.calls[0][0].where;
    expect(callWhere.AND).toBeUndefined();
    expect(res.rows).toHaveLength(2);
    expect(res.rows.map((r) => r.id)).toEqual(["v-a", "v-d"]);
  });

  it("filters products by vendor_category_id independently of Product.category_id", async () => {
    db.category.findFirst.mockResolvedValue({
      id: CAT_FAST_FOOD_ID,
      name: "Fast Food",
      slug: "fast-food",
      children: [],
    });
    const burger = makeProductRow({ id: "p-burger", name: "Burger", category_id: CAT_VEG_ID });
    db.product.findMany.mockResolvedValue([burger, burger]); // intentional duplicate
    db.product.count.mockResolvedValue(1);

    const res = await productRepo.listProducts(
      { vendorCategoryId: CAT_FAST_FOOD_ID, q: "Burger", city: "Sakti" },
      0,
      50
    );

    const callWhere = db.product.findMany.mock.calls[0][0].where;
    expect(callWhere.category_id).toBeUndefined();
    expect(callWhere.vendor).toEqual(
      expect.objectContaining({
        status: "APPROVED",
        deleted_at: null,
        is_open: true,
        AND: [
          {
            OR: [
              { category_id: { in: [CAT_FAST_FOOD_ID] } },
              {
                category_id: null,
                OR: [
                  { category: { equals: "Fast Food", mode: "insensitive" } },
                  { category: { equals: "fast-food", mode: "insensitive" } },
                ],
              },
            ],
          },
        ],
      })
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]!.id).toBe("p-burger");
  });

  it("preserves Product.category_id semantics for internal product category consumers", async () => {
    const tomato = makeProductRow({ id: "p-tomato", name: "Tomato", category_id: CAT_VEG_ID });
    db.product.findMany.mockResolvedValue([tomato]);
    db.product.count.mockResolvedValue(1);

    const res = await productRepo.listProducts({ categoryId: CAT_VEG_ID }, 0, 20);
    const callWhere = db.product.findMany.mock.calls[0][0].where;
    expect(callWhere.category_id).toBe(CAT_VEG_ID);
    expect(res.rows).toHaveLength(1);
  });

  it("prevents Mobile & Electronics vendor from appearing under Vegetables in nearby search", async () => {
    db.category.findFirst.mockResolvedValue({
      id: CAT_VEG_ID,
      name: "Vegetables",
      slug: "vegetables",
      children: [],
    });
    db.vendorProfile.findMany.mockResolvedValue([
      makeVendorRow({
        id: "v-b",
        business_name: "Vendor B Mobile",
        category_id: CAT_MOBILE_ID,
        category: "Mobile & Electronics",
        vendor_category: { id: CAT_MOBILE_ID, name: "Mobile & Electronics", slug: "mobile-electronics", parent_id: null },
      }),
      makeVendorRow({
        id: "v-c",
        business_name: "Vendor C Veg",
        category_id: CAT_VEG_ID,
        category: "Vegetables",
        vendor_category: { id: CAT_VEG_ID, name: "Vegetables", slug: "vegetables", parent_id: null },
      }),
      makeVendorRow({
        id: "v-c",
        business_name: "Vendor C Veg",
        category_id: CAT_VEG_ID,
        category: "Vegetables",
        vendor_category: { id: CAT_VEG_ID, name: "Vegetables", slug: "vegetables", parent_id: null },
      }),
    ]);

    const res = await vendorService.nearby(21.9588, 82.9588, 10, {
      category_id: CAT_VEG_ID,
    });

    expect(res.vendors).toHaveLength(1);
    expect(res.vendors[0]!.vendor.id).toBe("v-c");
  });

  it("prefers live vendor_category.name on enrichVendor so renames update labels immediately", () => {
    const renamed = enrichVendor(
      makeVendorRow({
        category_id: CAT_FAST_FOOD_ID,
        category: "Fast Food",
        vendor_category: {
          id: CAT_FAST_FOOD_ID,
          name: "Quick Bites & Fast Food",
          slug: "quick-bites-fast-food",
          parent_id: null,
        },
      }) as unknown as vendorRepo.VendorRow
    );
    expect(renamed.category).toBe("Quick Bites & Fast Food");
  });

  it("resolves vendor category assignment uniquely without guessing on ambiguity", async () => {
    db.category.findMany.mockResolvedValue([
      { id: CAT_FAST_FOOD_ID, name: "Fast Food", slug: "fast-food" },
      { id: CAT_MOBILE_ID, name: "Mobile & Electronics", slug: "mobile-electronics" },
    ]);

    const matched = await resolveVendorCategoryAssignment({ category: "  fast   food " });
    expect(matched).toEqual({ category_id: CAT_FAST_FOOD_ID, category: "Fast Food" });

    const unmatched = await resolveVendorCategoryAssignment({ category: "Legacy Text" });
    expect(unmatched).toEqual({ category_id: null, category: "Legacy Text" });

    db.category.findMany.mockResolvedValue([
      { id: "c1", name: "Snacks", slug: "snacks-1" },
      { id: "c2", name: "Snacks", slug: "snacks-2" },
    ]);
    await expect(resolveVendorCategoryAssignment({ category: "Snacks" })).rejects.toMatchObject({
      code: "AMBIGUOUS_CATEGORY",
    });
  });

  it("counts vendors by category_id FK and legacy fallback in vendorCountsByCategory", async () => {
    db.category.findMany.mockResolvedValue([
      { id: CAT_FAST_FOOD_ID, name: "Fast Food", slug: "fast-food" },
      { id: CAT_VEG_ID, name: "Vegetables", slug: "vegetables" },
    ]);
    db.vendorProfile.findMany.mockResolvedValue([
      { id: "v1", category_id: CAT_FAST_FOOD_ID, category: "Old Name" },
      { id: "v2", category_id: null, category: "Fast Food" },
      { id: "v3", category_id: CAT_MOBILE_ID, category: "Fast Food" }, // FK wins: belongs to Mobile, not Fast Food!
    ]);

    const counts = await categoryRepo.vendorCountsByCategory();
    expect(counts.get(CAT_FAST_FOOD_ID)).toBe(2);
    expect(counts.get(CAT_VEG_ID)).toBeUndefined();
  });

  it("validates subcategory_id on /vendors and vendor_category_id on /products", async () => {
    const badVendorRes = await request(app).get("/api/v1/vendors?subcategory_id=not-a-uuid");
    expect(badVendorRes.status).toBe(422);

    const badProductRes = await request(app).get("/api/v1/products?vendor_category_id=not-a-uuid");
    expect(badProductRes.status).toBe(422);
  });
});
