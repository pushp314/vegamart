import { vendorService } from "../../src/services/vendor.service";

jest.mock("../../src/repositories/vendor.repository", () => ({
  findById: jest.fn(),
  findByUserId: jest.fn(),
  findBySlug: jest.fn(),
  listVendors: jest.fn(),
  listSlugs: jest.fn(),
  updateVendor: jest.fn(),
}));

jest.mock("../../src/services/audit.service", () => ({
  auditService: { record: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock("../../src/database/cache", () => ({
  cacheService: {
    remember: jest.fn().mockImplementation((_ns, _key, load) => load()),
    invalidateNamespace: jest.fn().mockResolvedValue(undefined),
    invalidateEntity: jest.fn().mockResolvedValue(undefined),
  },
}));

const mockPrismaVendorReview = {
  findFirst: jest.fn(),
  findMany: jest.fn(),
  count: jest.fn(),
  create: jest.fn(),
  aggregate: jest.fn(),
  groupBy: jest.fn(),
};

const mockPrismaVendorProfile = {
  update: jest.fn(),
};

const mockPrismaReview = {
  findMany: jest.fn(),
};

const mockPrismaOrder = {
  findFirst: jest.fn(),
};

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    vendorReview: {
      findFirst: (...args: unknown[]) => mockPrismaVendorReview.findFirst(...args),
      findMany: (...args: unknown[]) => mockPrismaVendorReview.findMany(...args),
      count: (...args: unknown[]) => mockPrismaVendorReview.count(...args),
      create: (...args: unknown[]) => mockPrismaVendorReview.create(...args),
      aggregate: (...args: unknown[]) => mockPrismaVendorReview.aggregate(...args),
      groupBy: (...args: unknown[]) => mockPrismaVendorReview.groupBy(...args),
    },
    vendorProfile: {
      update: (...args: unknown[]) => mockPrismaVendorProfile.update(...args),
    },
    review: {
      findMany: (...args: unknown[]) => mockPrismaReview.findMany(...args),
    },
    order: {
      findFirst: (...args: unknown[]) => mockPrismaOrder.findFirst(...args),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        vendorReview: mockPrismaVendorReview,
        vendorProfile: mockPrismaVendorProfile,
      }),
    ),
  },
}));

import * as vendorRepo from "../../src/repositories/vendor.repository";
import { cacheService } from "../../src/database/cache";

const repo = vendorRepo as jest.Mocked<typeof vendorRepo>;
const cache = cacheService as jest.Mocked<typeof cacheService>;

const VENDOR_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const CUSTOMER_ID = "33333333-3333-4333-8333-333333333333";
const ORDER_ID = "44444444-4444-4444-8444-444444444444";

const mockReq = { user: { id: CUSTOMER_ID }, headers: {} } as any;

function makeApprovedVendor(overrides: Record<string, unknown> = {}) {
  return {
    id: VENDOR_ID,
    user_id: OWNER_ID,
    business_name: "Fresh Gali Mart",
    status: "APPROVED",
    rating: 4.5,
    review_count: 2,
    deleted_at: null,
    ...overrides,
  } as any;
}

describe("vendorService reviews (VEGAMART-003)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("createReview", () => {
    it("creates a shop review, updates vendor rating & review_count, and invalidates vendor cache", async () => {
      repo.findById.mockResolvedValue(makeApprovedVendor());
      mockPrismaVendorReview.findFirst.mockResolvedValue(null);
      mockPrismaVendorReview.create.mockResolvedValue({
        id: "rev-1",
        vendor_id: VENDOR_ID,
        rating: 5,
        title: "Great store",
        comment: "Fresh produce!",
        is_verified: false,
        images: [],
        created_at: new Date("2026-12-23T00:00:00Z"),
        user: { id: CUSTOMER_ID, name: "Asha", avatar_url: null },
      });
      mockPrismaVendorReview.aggregate.mockResolvedValue({
        _avg: { rating: 4.67 },
        _count: { rating: 3 },
      });

      const created = await vendorService.createReview(
        CUSTOMER_ID,
        VENDOR_ID,
        { rating: 5, title: "Great store", comment: "Fresh produce!" },
        mockReq,
      );

      expect(created.id).toBe("rev-1");
      expect(mockPrismaVendorProfile.update).toHaveBeenCalledWith({
        where: { id: VENDOR_ID },
        data: { rating: 4.67, review_count: 3 },
      });
      expect(cache.invalidateNamespace).toHaveBeenCalledWith("vendor");
    });

    it("rejects reviewing an unapproved or missing vendor", async () => {
      repo.findById.mockResolvedValue(makeApprovedVendor({ status: "PENDING" }));

      await expect(
        vendorService.createReview(CUSTOMER_ID, VENDOR_ID, { rating: 5 }, mockReq),
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("prevents vendors from reviewing their own shop", async () => {
      repo.findById.mockResolvedValue(makeApprovedVendor());

      await expect(
        vendorService.createReview(OWNER_ID, VENDOR_ID, { rating: 5 }, mockReq),
      ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("prevents duplicate reviews from the same customer", async () => {
      repo.findById.mockResolvedValue(makeApprovedVendor());
      mockPrismaVendorReview.findFirst.mockResolvedValue({ id: "existing-rev" });

      await expect(
        vendorService.createReview(CUSTOMER_ID, VENDOR_ID, { rating: 4 }, mockReq),
      ).rejects.toMatchObject({ statusCode: 409 });
    });

    it("rejects spoofing an order_id that does not belong to the customer and vendor", async () => {
      repo.findById.mockResolvedValue(makeApprovedVendor());
      mockPrismaVendorReview.findFirst.mockResolvedValue(null);
      mockPrismaOrder.findFirst.mockResolvedValue(null);

      await expect(
        vendorService.createReview(
          CUSTOMER_ID,
          VENDOR_ID,
          { rating: 5, order_id: ORDER_ID },
          mockReq,
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe("listReviews", () => {
    it("returns paginated visible reviews (deleted_at: null) and summary counts for an approved vendor", async () => {
      repo.findById.mockResolvedValue(makeApprovedVendor());
      mockPrismaVendorReview.findMany.mockResolvedValue([
        {
          id: "rev-1",
          vendor_id: VENDOR_ID,
          rating: 5,
          title: null,
          comment: "Quick delivery",
          is_verified: true,
          images: [],
          created_at: new Date("2026-12-23T00:00:00Z"),
          user: { id: CUSTOMER_ID, name: "Asha", avatar_url: null },
        },
      ]);
      mockPrismaVendorReview.count.mockResolvedValue(1);
      mockPrismaVendorReview.aggregate.mockResolvedValue({
        _avg: { rating: 5 },
        _count: { rating: 1 },
      });
      mockPrismaVendorReview.groupBy.mockResolvedValue([
        { rating: 5, _count: { rating: 1 } },
      ]);

      const result = await vendorService.listReviews(VENDOR_ID, { page: 1, per_page: 20 });

      expect(mockPrismaVendorReview.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { vendor_id: VENDOR_ID, deleted_at: null },
        }),
      );
      expect(result.reviews).toHaveLength(1);
      expect(result.summary.average_rating).toBe(5);
      expect(result.summary.total_reviews).toBe(1);
    });

    it("throws 404 when listing reviews for a non-approved vendor", async () => {
      repo.findById.mockResolvedValue(makeApprovedVendor({ status: "SUSPENDED" }));

      await expect(vendorService.listReviews(VENDOR_ID)).rejects.toMatchObject({
        statusCode: 404,
      });
    });
  });

  describe("getMyReviews", () => {
    it("combines visible vendor shop reviews and product reviews ordered newest first", async () => {
      repo.findByUserId.mockResolvedValue(makeApprovedVendor());
      mockPrismaVendorReview.findMany.mockResolvedValue([
        {
          id: "shop-rev-1",
          rating: 5,
          title: null,
          comment: "Great shop!",
          is_verified: true,
          created_at: new Date("2026-12-23T01:00:00Z"),
          user: { id: CUSTOMER_ID, name: "Asha", avatar_url: null },
        },
      ]);
      mockPrismaReview.findMany.mockResolvedValue([
        {
          id: "prod-rev-1",
          rating: 4,
          title: null,
          comment: "Nice mangoes",
          is_verified: false,
          created_at: new Date("2026-12-22T12:00:00Z"),
          product: { id: "p-1", name: "Alphonso Mango", slug: "alphonso", images: [] },
          user: { id: CUSTOMER_ID, name: "Asha", avatar_url: null },
        },
      ]);

      const reviews = await vendorService.getMyReviews(OWNER_ID);

      expect(reviews).toHaveLength(2);
      expect(reviews[0]?.id).toBe("shop-rev-1");
      expect(reviews[0]?.target_type).toBe("vendor");
      expect(reviews[1]?.id).toBe("prod-rev-1");
      expect(reviews[1]?.target_type).toBe("product");
    });
  });
});
