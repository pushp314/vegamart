import crypto from "node:crypto";
import request from "supertest";

import app from "../../src/app";
import prisma from "../../src/database/prisma";

describe("VEGAMART-015 — Category, Budget, Search, Pagination & Storefront Isolation (Real Test DB)", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const catFastFoodId = crypto.randomUUID();
  const catGroceryId = crypto.randomUUID();
  const catBeveragesId = crypto.randomUUID();
  const vendorAId = crypto.randomUUID();
  const vendorBId = crypto.randomUUID();
  const customStartersId = crypto.randomUUID();
  const customMealsId = crypto.randomUUID();

  const createdProductIds: string[] = [];

  beforeAll(async () => {
    const vendorRole =
      (await prisma.role.findFirst({ where: { slug: "vendor" } })) ??
      (await prisma.role.create({ data: { name: "Vendor", slug: "vendor" } }));

    await prisma.user.createMany({
      data: [
        {
          id: userAId,
          role_id: vendorRole.id,
          name: `Filter Vendor A ${runId}`,
          email: `f015a_${runId}@test.local`,
          phone: `96${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: userBId,
          role_id: vendorRole.id,
          name: `Filter Vendor B ${runId}`,
          email: `f015b_${runId}@test.local`,
          phone: `97${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
      ],
    });

    await prisma.category.createMany({
      data: [
        {
          id: catFastFoodId,
          name: `Fast Food ${runId}`,
          slug: `fast-food-${runId}`,
          image_url: "https://cdn.example.com/fastfood.jpg",
          is_active: true,
        },
        {
          id: catGroceryId,
          name: `Groceries ${runId}`,
          slug: `groceries-${runId}`,
          image_url: "https://cdn.example.com/grocery.jpg",
          is_active: true,
        },
        {
          id: catBeveragesId,
          name: `Beverages ${runId}`,
          slug: `beverages-${runId}`,
          image_url: "https://cdn.example.com/beverages.jpg",
          is_active: true,
        },
      ],
    });

    await prisma.vendorProfile.createMany({
      data: [
        {
          id: vendorAId,
          user_id: userAId,
          business_name: `Spice Hub ${runId}`,
          slug: `spice-hub-${runId}`,
          category_id: catFastFoodId,
          category: `Fast Food ${runId}`,
          address: "100 Main St",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          status: "APPROVED",
          is_verified: true,
          is_open: true,
          personal_store_enabled: true,
        },
        {
          id: vendorBId,
          user_id: userBId,
          business_name: `Daily Basket ${runId}`,
          slug: `daily-basket-${runId}`,
          category_id: catGroceryId,
          category: `Groceries ${runId}`,
          address: "200 Market Rd",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          status: "APPROVED",
          is_verified: true,
          is_open: true,
          personal_store_enabled: true,
        },
      ],
    });

    await prisma.vendorCustomCategory.createMany({
      data: [
        { id: customStartersId, vendor_id: vendorAId, name: "Crispy Starters" },
        { id: customMealsId, vendor_id: vendorAId, name: "Full Meals" },
      ],
    });

    const fixtures = [
      // Vendor A (custom categories + varying prices + pack variants)
      {
        id: crypto.randomUUID(),
        vendor_id: vendorAId,
        category_id: catFastFoodId,
        vendor_custom_category_id: customStartersId,
        name: `Budget Fries ${runId}`,
        slug: `budget-fries-${runId}`,
        price: 90,
        mrp: 110,
        unit: "1 pack",
      },
      {
        id: crypto.randomUUID(),
        vendor_id: vendorAId,
        category_id: catFastFoodId,
        vendor_custom_category_id: customStartersId,
        name: `Spicy Noodles ${runId}`,
        slug: `spicy-noodles-${runId}`,
        price: 180,
        mrp: 200,
        unit: "1 bowl",
      },
      {
        id: crypto.randomUUID(),
        vendor_id: vendorAId,
        category_id: catFastFoodId,
        vendor_custom_category_id: customStartersId,
        name: `Paneer Platter ${runId}`,
        slug: `paneer-platter-${runId}`,
        price: 250,
        mrp: 300,
        unit: "Full",
        variants: [
          { unit: "Half", price: 120, mrp: 150 },
          { unit: "Full", price: 250, mrp: 300 },
        ],
      },
      {
        id: crypto.randomUUID(),
        vendor_id: vendorAId,
        category_id: catFastFoodId,
        vendor_custom_category_id: customMealsId,
        name: `Family Thali ${runId}`,
        slug: `family-thali-${runId}`,
        price: 550,
        mrp: 650,
        unit: "1 box",
      },
      // Vendor B (no custom categories — uses Product.category_id fallback)
      {
        id: crypto.randomUUID(),
        vendor_id: vendorBId,
        category_id: catGroceryId,
        vendor_custom_category_id: null,
        name: `Organic Rice ${runId}`,
        slug: `organic-rice-${runId}`,
        price: 150,
        mrp: 180,
        unit: "1 kg",
      },
      {
        id: crypto.randomUUID(),
        vendor_id: vendorBId,
        category_id: catBeveragesId,
        vendor_custom_category_id: null,
        name: `Cold Brew Bottle ${runId}`,
        slug: `cold-brew-${runId}`,
        price: 95,
        mrp: 120,
        unit: "250 ml",
      },
      {
        id: crypto.randomUUID(),
        vendor_id: vendorBId,
        category_id: catBeveragesId,
        vendor_custom_category_id: null,
        name: `Matcha Tin ${runId}`,
        slug: `matcha-tin-${runId}`,
        price: 1100,
        mrp: 1250,
        unit: "100 g",
      },
    ];

    for (const f of fixtures) {
      createdProductIds.push(f.id);
      await prisma.product.create({
        data: {
          ...f,
          stock: 20,
          total_stock: 20,
          is_active: true,
          is_available: true,
        },
      });
    }
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } }).catch(() => {});
    await prisma.vendorCustomCategory
      .deleteMany({ where: { id: { in: [customStartersId, customMealsId] } } })
      .catch(() => {});
    await prisma.vendorProfile
      .deleteMany({ where: { id: { in: [vendorAId, vendorBId] } } })
      .catch(() => {});
    await prisma.category
      .deleteMany({ where: { id: { in: [catFastFoodId, catGroceryId, catBeveragesId] } } })
      .catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId] } } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("filters marketplace products by vendor_category_id + max_price + q cleanly and enforces base selling price", async () => {
    // Budget <= 200 inside Fast Food returns Budget Fries (90) and Spicy Noodles (180),
    // excluding Paneer Platter (base price 250 even though Half variant is 120) and Family Thali (550),
    // and excluding Vendor B Grocery/Beverage items.
    const res = await request(app).get(
      `/api/v1/products?vendor_category_id=${catFastFoodId}&max_price=200`,
    );
    expect(res.status).toBe(200);
    const names = (res.body.data as Array<{ name: string; price: number }>).map((p) => p.name);
    expect(names).toEqual(
      expect.arrayContaining([`Budget Fries ${runId}`, `Spicy Noodles ${runId}`]),
    );
    expect(names).not.toContain(`Paneer Platter ${runId}`);
    expect(names).not.toContain(`Family Thali ${runId}`);
    expect(names).not.toContain(`Cold Brew Bottle ${runId}`);

    for (const row of res.body.data as Array<{ price: number | string }>) {
      expect(Number(row.price)).toBeLessThanOrEqual(200);
    }

    // Budget <= 300 includes Paneer Platter (250) and combines cleanly with search q
    const searchRes = await request(app).get(
      `/api/v1/products?vendor_category_id=${catFastFoodId}&max_price=300&q=Platter`,
    );
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].name).toBe(`Paneer Platter ${runId}`);
  });

  it("preserves vendor_id isolation, vendor_custom_category_id, max_price, and accurate pagination inside a vendor storefront", async () => {
    const page1 = await request(app).get(
      `/api/v1/products?vendor_id=${vendorAId}&vendor_custom_category_id=${customStartersId}&max_price=300&per_page=2&page=1&sort=price_asc`,
    );
    expect(page1.status).toBe(200);
    expect(page1.body.pagination.total).toBe(3);
    expect(page1.body.pagination.total_pages).toBe(2);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.data.every((p: { vendor_id: string }) => p.vendor_id === vendorAId)).toBe(
      true,
    );

    const page2 = await request(app).get(
      `/api/v1/products?vendor_id=${vendorAId}&vendor_custom_category_id=${customStartersId}&max_price=300&per_page=2&page=2&sort=price_asc`,
    );
    expect(page2.status).toBe(200);
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.data[0].name).toBe(`Paneer Platter ${runId}`);

    const combinedIds = [...page1.body.data, ...page2.body.data].map((p: { id: string }) => p.id);
    expect(new Set(combinedIds).size).toBe(3);
  });

  it("provides meaningful DB fallback product categories when vendor has no custom categories without cross-vendor leakage", async () => {
    const catsRes = await request(app).get(`/api/v1/vendors/${vendorBId}/product-categories`);
    expect(catsRes.status).toBe(200);
    const catIds = (catsRes.body.data as Array<{ id: string }>).map((c) => c.id);
    expect(catIds).toContain(catGroceryId);
    expect(catIds).toContain(catBeveragesId);
    expect(catIds).not.toContain(catFastFoodId);

    const filteredFallback = await request(app).get(
      `/api/v1/products?vendor_id=${vendorBId}&category_id=${catBeveragesId}&max_price=100`,
    );
    expect(filteredFallback.status).toBe(200);
    expect(filteredFallback.body.data).toHaveLength(1);
    expect(filteredFallback.body.data[0].name).toBe(`Cold Brew Bottle ${runId}`);
  });
});
