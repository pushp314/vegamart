import { Prisma, VendorStatus } from "@prisma/client";
import request from "supertest";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    vendorProfile: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    product: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    masterOrder: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
    },
    order: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    cart: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    cartItem: {
      deleteMany: jest.fn(),
    },
    deliveryTracking: {
      findFirst: jest.fn(),
    },
    systemSetting: {
      findMany: jest.fn().mockResolvedValue([]),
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
import { productService } from "../../src/services/product.service";
import { orderService } from "../../src/services/order.service";
import { checkoutService } from "../../src/services/checkout.service";
import { verifyAccessToken } from "../../src/services/token.service";
import * as cartUtils from "../../src/utils/cart";

const db = prisma as unknown as {
  vendorProfile: { findFirst: jest.Mock; findUnique: jest.Mock };
  product: { findFirst: jest.Mock; findMany: jest.Mock; count: jest.Mock };
  masterOrder: { findMany: jest.Mock; findUnique: jest.Mock; findFirst: jest.Mock; count: jest.Mock };
  order: { findUnique: jest.Mock; findFirst: jest.Mock };
  deliveryTracking: { findFirst: jest.Mock };
};

const VENDOR_A_ID = "11111111-1111-4111-8111-111111111111";
const VENDOR_B_ID = "22222222-2222-4222-8222-222222222222";
const PROD_A_ID = "aaaa1111-1111-4111-8111-111111111111";
const PROD_B_ID = "bbbb2222-2222-4222-8222-222222222222";
const ADDRESS_ID = "33333333-3333-4333-8333-333333333333";
const CUSTOMER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER_CUSTOMER_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ORDER_B_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const mockReq = { user: { id: CUSTOMER_ID }, headers: {}, ip: "127.0.0.1" } as unknown as import("express").Request;

function makeProductRow(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id: PROD_A_ID,
    vendor_id: VENDOR_A_ID,
    category_id: "cat-1",
    vendor_custom_category_id: null,
    name: "Fresh Apple",
    slug: "fresh-apple",
    description: null,
    price: new Prisma.Decimal(100),
    mrp: new Prisma.Decimal(120),
    tax_rate: new Prisma.Decimal(0),
    unit: "1 kg",
    tag: null,
    variants: null,
    stock: 15,
    is_available: true,
    is_active: true,
    is_featured: false,
    is_vegetarian: true,
    rating: new Prisma.Decimal(4.5),
    review_count: 1,
    deleted_at: null,
    created_at: now,
    updated_at: now,
    images: [],
    category: { id: "cat-1", name: "Fruits", slug: "fruits" },
    vendor_custom_category: null,
    vendor: {
      id: VENDOR_A_ID,
      business_name: "Vendor A Store",
      slug: "vendor-a-store",
      personal_store_enabled: true,
      status: VendorStatus.APPROVED,
      is_open: true,
      provides_delivery: false,
      advance_payment_percentage: new Prisma.Decimal(10),
      delivery_options: [],
    },
    ...overrides,
  };
}

describe("VEGAMART-007 Independent vendor-specific shopping experience", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Backend product ownership scoping", () => {
    it("allows reading product belonging to the requested vendor_id", async () => {
      db.product.findFirst.mockResolvedValue(makeProductRow());

      const prod = await productService.getById(PROD_A_ID, { vendorId: VENDOR_A_ID });
      expect(prod.id).toBe(PROD_A_ID);
      expect(prod.vendor_id).toBe(VENDOR_A_ID);
    });

    it("rejects with 404 when a product belongs to a different vendor than vendor_id", async () => {
      db.product.findFirst.mockResolvedValue(
        makeProductRow({ id: PROD_B_ID, vendor_id: VENDOR_B_ID }),
      );

      await expect(
        productService.getById(PROD_B_ID, { vendorId: VENDOR_A_ID }),
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("rejects GET /products/:product_id with invalid vendor_id query param (422)", async () => {
      const res = await request(app).get(`/api/v1/products/${PROD_A_ID}?vendor_id=bad-id`);
      expect(res.status).toBe(422);
    });
  });

  describe("Backend checkout vendor isolation & activation checks", () => {
    it("blocks storefront checkout when cart contains items from another vendor", async () => {
      db.vendorProfile.findFirst.mockResolvedValue({
        id: VENDOR_A_ID,
        business_name: "Vendor A Store",
        slug: "vendor-a-store",
        status: VendorStatus.APPROVED,
        personal_store_enabled: true,
        is_open: true,
      });

      const spyCart = jest.spyOn(cartUtils, "cartFromItems").mockResolvedValue({
        id: "virtual",
        items: [
          {
            id: "ci-1",
            product_id: PROD_B_ID,
            quantity: 1,
            selected_unit: "1 kg",
            price_snapshot: new Prisma.Decimal(80),
            product: makeProductRow({ id: PROD_B_ID, vendor_id: VENDOR_B_ID }) as any,
          },
        ],
      } as any);

      await expect(
        checkoutService.createOrderFromCart(
          CUSTOMER_ID,
          {
            vendor_id: VENDOR_A_ID,
            address_id: ADDRESS_ID,
            payment_method: "COD",
            items: [{ product_id: PROD_B_ID, quantity: 1 }],
          },
          mockReq,
        ),
      ).rejects.toMatchObject({ statusCode: 400, code: "CROSS_VENDOR_CART_NOT_ALLOWED" });

      spyCart.mockRestore();
    });

    it("blocks storefront checkout when vendor personal storefront is disabled (403)", async () => {
      db.vendorProfile.findFirst.mockResolvedValue({
        id: VENDOR_A_ID,
        business_name: "Vendor A Store",
        slug: "vendor-a-store",
        status: VendorStatus.APPROVED,
        personal_store_enabled: false,
        is_open: true,
      });

      const spyCart = jest.spyOn(cartUtils, "cartFromItems").mockResolvedValue({
        id: "virtual",
        items: [
          {
            id: "ci-1",
            product_id: PROD_A_ID,
            quantity: 1,
            selected_unit: "1 kg",
            price_snapshot: new Prisma.Decimal(100),
            product: makeProductRow() as any,
          },
        ],
      } as any);

      await expect(
        checkoutService.createOrderFromCart(
          CUSTOMER_ID,
          {
            vendor_id: VENDOR_A_ID,
            address_id: ADDRESS_ID,
            payment_method: "COD",
            items: [{ product_id: PROD_A_ID, quantity: 1 }],
          },
          mockReq,
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: "PERSONAL_STORE_DISABLED" });

      spyCart.mockRestore();
    });

    it("blocks storefront checkout for suspended vendors regardless of personal_store_enabled (403)", async () => {
      db.vendorProfile.findFirst.mockResolvedValue({
        id: VENDOR_A_ID,
        business_name: "Vendor A Store",
        slug: "vendor-a-store",
        status: VendorStatus.SUSPENDED,
        personal_store_enabled: true,
        is_open: false,
      });

      const spyCart = jest.spyOn(cartUtils, "cartFromItems").mockResolvedValue({
        id: "virtual",
        items: [
          {
            id: "ci-1",
            product_id: PROD_A_ID,
            quantity: 1,
            selected_unit: "1 kg",
            price_snapshot: new Prisma.Decimal(100),
            product: makeProductRow() as any,
          },
        ],
      } as any);

      await expect(
        checkoutService.createOrderFromCart(
          CUSTOMER_ID,
          {
            vendor_id: VENDOR_A_ID,
            address_id: ADDRESS_ID,
            payment_method: "COD",
            items: [{ product_id: PROD_A_ID, quantity: 1 }],
          },
          mockReq,
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: "VENDOR_NOT_APPROVED" });

      spyCart.mockRestore();
    });
  });

  describe("Backend customer order scoping & privacy", () => {
    it("filters listMyOrders strictly by vendor_id when requested", async () => {
      db.masterOrder.findMany.mockResolvedValue([
        {
          id: "mo-1",
          order_number: "ORD-1001",
          status: "PENDING",
          total_amount: new Prisma.Decimal(250),
          delivery_fee: new Prisma.Decimal(0),
          tax: new Prisma.Decimal(0),
          platform_fee: new Prisma.Decimal(0),
          additional_charges: [],
          payment_method: "COD",
          payment_status: "UNPAID",
          created_at: new Date(),
          delivery_partner_id: null,
          delivery_partner: null,
          orders: [
            {
              id: "sub-a",
              vendor_id: VENDOR_A_ID,
              order_number: "ORD-1001-A",
              status: "PENDING",
              total: new Prisma.Decimal(150),
              delivery_fee: new Prisma.Decimal(0),
              tax: new Prisma.Decimal(0),
              delivery_partner_id: null,
              delivery_note: null,
              vendor: { id: VENDOR_A_ID, business_name: "Vendor A Store", slug: "vendor-a-store" },
              items: [{ id: "it-a", unit_price: 150, quantity: 1, status: "active" }],
            },
          ],
        },
      ]);
      db.masterOrder.count.mockResolvedValue(1);

      const res = await orderService.listMyOrders(CUSTOMER_ID, { vendor_id: VENDOR_A_ID });

      expect(db.masterOrder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            user_id: CUSTOMER_ID,
            orders: { some: { vendor_id: VENDOR_A_ID } },
          }),
        }),
      );
      expect(res.rows).toHaveLength(1);
      expect(res.rows[0]?.vendors).toHaveLength(1);
      expect(res.rows[0]?.vendors[0]?.id).toBe(VENDOR_A_ID);
    });

    it("prevents customer from viewing another customer's order (403) and blocks viewing another vendor's order inside Store A (404)", async () => {
      db.masterOrder.findUnique.mockResolvedValue(null);
      db.masterOrder.findFirst.mockResolvedValue(null);
      db.order.findUnique.mockResolvedValue({
        id: ORDER_B_ID,
        user_id: OTHER_CUSTOMER_ID,
        vendor_id: VENDOR_A_ID,
        order_number: "ORD-999",
        status: "PENDING",
        items: [],
      });

      await expect(
        orderService.getOrderForUser(CUSTOMER_ID, ORDER_B_ID, { vendorId: VENDOR_A_ID }),
      ).rejects.toMatchObject({ statusCode: 403 });

      db.order.findUnique.mockResolvedValue({
        id: ORDER_B_ID,
        user_id: CUSTOMER_ID,
        vendor_id: VENDOR_B_ID,
        order_number: "ORD-999",
        status: "PENDING",
        items: [],
      });

      await expect(
        orderService.getOrderForUser(CUSTOMER_ID, ORDER_B_ID, { vendorId: VENDOR_A_ID }),
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("validates GET /orders?vendor_id and rejects unauthenticated requests", async () => {
      const unauth = await request(app).get(`/api/v1/orders?vendor_id=${VENDOR_A_ID}`);
      expect(unauth.status).toBe(401);

      (verifyAccessToken as jest.Mock).mockReturnValue({
        sub: CUSTOMER_ID,
        role: "customer",
        email: "cust@example.com",
        session_id: "sess-1",
      });

      const badQuery = await request(app)
        .get("/api/v1/orders?vendor_id=invalid-uuid")
        .set("Authorization", "Bearer cust-token");
      expect(badQuery.status).toBe(422);
    });
  });
});
