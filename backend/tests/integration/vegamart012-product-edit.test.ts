import crypto from "node:crypto";
import request from "supertest";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { ROLES } from "../../src/constants/roles";
import { signAccessToken } from "../../src/services/token.service";
import { productService } from "../../src/services/product.service";
import * as productRepo from "../../src/repositories/product.repository";

describe("VEGAMART-012 — Product Editing & Category Integrity (Real Test DB)", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const vendorUserId = crypto.randomUUID();
  const otherVendorUserId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const catVegetablesId = crypto.randomUUID();
  const catFastFoodId = crypto.randomUUID();
  const subCatSnacksId = crypto.randomUUID();
  const vendorId = crypto.randomUUID();
  const otherVendorId = crypto.randomUUID();
  const customCatAId = crypto.randomUUID();
  const customCatBId = crypto.randomUUID();
  const otherVendorCustomCatId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const imageId = crypto.randomUUID();

  let vendorToken = "";

  beforeAll(async () => {
    const vendorRole =
      (await prisma.role.findFirst({ where: { slug: "vendor" } })) ??
      (await prisma.role.create({ data: { name: "Vendor", slug: "vendor" } }));

    await prisma.user.createMany({
      data: [
        {
          id: vendorUserId,
          role_id: vendorRole.id,
          name: `Test Vendor ${runId}`,
          email: `v012_${runId}@test.local`,
          phone: `91${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: otherVendorUserId,
          role_id: vendorRole.id,
          name: `Other Vendor ${runId}`,
          email: `v012_other_${runId}@test.local`,
          phone: `92${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
      ],
    });

    await prisma.session.create({
      data: {
        id: sessionId,
        user_id: vendorUserId,
        is_active: true,
        expires_at: new Date(Date.now() + 3600_000),
      },
    });

    await prisma.category.createMany({
      data: [
        {
          id: catVegetablesId,
          name: `Vegetables ${runId}`,
          slug: `vegetables-${runId}`,
          is_active: true,
        },
        {
          id: catFastFoodId,
          name: `Fast Food ${runId}`,
          slug: `fast-food-${runId}`,
          is_active: true,
        },
        {
          id: subCatSnacksId,
          name: `Starters ${runId}`,
          slug: `starters-${runId}`,
          parent_id: catFastFoodId,
          is_active: true,
        },
      ],
    });

    await prisma.vendorProfile.createMany({
      data: [
        {
          id: vendorId,
          user_id: vendorUserId,
          business_name: `Wok & Bistro ${runId}`,
          slug: `wok-bistro-${runId}`,
          category_id: catFastFoodId,
          category: `Fast Food ${runId}`,
          address: "100 MG Road",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          status: "APPROVED",
          is_verified: true,
          is_open: true,
        },
        {
          id: otherVendorId,
          user_id: otherVendorUserId,
          business_name: `Other Mart ${runId}`,
          slug: `other-mart-${runId}`,
          category_id: catVegetablesId,
          category: `Vegetables ${runId}`,
          address: "200 Brigade Road",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          status: "APPROVED",
          is_verified: true,
          is_open: true,
        },
      ],
    });

    await prisma.vendorCustomCategory.createMany({
      data: [
        { id: customCatAId, vendor_id: vendorId, name: "Chinese Starters" },
        { id: customCatBId, vendor_id: vendorId, name: "Chef Specials" },
        { id: otherVendorCustomCatId, vendor_id: otherVendorId, name: "Foreign Category" },
      ],
    });

    await prisma.product.create({
      data: {
        id: productId,
        vendor_id: vendorId,
        category_id: catVegetablesId,
        name: "Honey Chilli Potato",
        slug: `honey-chilli-potato-${runId}`,
        description: "Crispy potatoes\n\nGlazed in chilli honey sauce",
        price: 180,
        mrp: 220,
        tax_rate: 5,
        unit: "1 plate",
        variants: [
          { unit: "Half", price: 120, mrp: 150 },
          { unit: "Full", price: 180, mrp: 220 },
        ],
        stock: 10,
        total_stock: 10,
        is_active: true,
        is_available: true,
      },
    });

    await prisma.productImage.create({
      data: {
        id: imageId,
        product_id: productId,
        url: "https://cdn.example.com/honey-chilli-potato.jpg",
        is_primary: true,
        sort_order: 0,
      },
    });

    await prisma.inventoryItem.create({
      data: {
        product_id: productId,
        quantity: 12,
        reserved: 2,
      },
    });

    vendorToken = signAccessToken({
      sub: vendorUserId,
      email: `v012_${runId}@test.local`,
      role: ROLES.VENDOR,
      session_id: sessionId,
    });
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { entity_id: productId } }).catch(() => {});
    await prisma.inventoryItem.deleteMany({ where: { product_id: productId } }).catch(() => {});
    await prisma.productImage.deleteMany({ where: { product_id: productId } }).catch(() => {});
    await prisma.product.deleteMany({ where: { id: productId } }).catch(() => {});
    await prisma.vendorCustomCategory
      .deleteMany({ where: { id: { in: [customCatAId, customCatBId, otherVendorCustomCatId] } } })
      .catch(() => {});
    await prisma.vendorProfile
      .deleteMany({ where: { id: { in: [vendorId, otherVendorId] } } })
      .catch(() => {});
    await prisma.category
      .deleteMany({ where: { id: { in: [subCatSnacksId, catFastFoodId, catVegetablesId] } } })
      .catch(() => {});
    await prisma.session.deleteMany({ where: { id: sessionId } }).catch(() => {});
    await prisma.user
      .deleteMany({ where: { id: { in: [vendorUserId, otherVendorUserId] } } })
      .catch(() => {});
    await prisma.$disconnect();
  });

  it("edits an existing product with no custom category (sending category_id and vendor_custom_category_id: null)", async () => {
    const res = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({
        category_id: catVegetablesId,
        vendor_custom_category_id: null,
        price: 185,
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBe(productId);
    expect(res.body.data.slug).toBe(`honey-chilli-potato-${runId}`);
    expect(res.body.data.vendor_custom_category_id).toBeNull();
    expect(Number(res.body.data.price)).toBe(185);
    expect(Number(res.body.data.mrp)).toBe(220);
    expect(res.body.data.description).toBe("Crispy potatoes\n\nGlazed in chilli honey sauce");
    expect(res.body.data.images).toHaveLength(1);
    expect(res.body.data.images[0].id).toBe(imageId);
  });

  it("assigns and changes a vendor custom category alongside marketplace category_id", async () => {
    const assignRes = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({
        category_id: catFastFoodId,
        subcategory_id: subCatSnacksId,
        vendor_custom_category_id: customCatAId,
      });

    expect(assignRes.status).toBe(200);
    expect(assignRes.body.data.category_id).toBe(catFastFoodId);
    expect(assignRes.body.data.subcategory_id).toBe(subCatSnacksId);
    expect(assignRes.body.data.vendor_custom_category_id).toBe(customCatAId);
    expect(assignRes.body.data.vendor_custom_category?.name).toBe("Chinese Starters");

    const changeRes = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({
        category_id: catFastFoodId,
        vendor_custom_category_id: customCatBId,
      });

    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.vendor_custom_category_id).toBe(customCatBId);
    expect(changeRes.body.data.vendor_custom_category?.name).toBe("Chef Specials");
  });

  it("removes a custom category independently (vendor_custom_category_id: null) without Malformed query", async () => {
    const res = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({
        category_id: catFastFoodId,
        vendor_custom_category_id: null,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.category_id).toBe(catFastFoodId);
    expect(res.body.data.vendor_custom_category_id).toBeNull();
    expect(res.body.data.vendor_custom_category).toBeNull();
  });

  it("updates variants and stock atomically while preserving reserved inventory and existing identifiers", async () => {
    const updatedVariants = [
      { unit: "Half", price: 130, mrp: 160 },
      { unit: "Full", price: 199, mrp: 240 },
    ];
    const res = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({
        variants: updatedVariants,
        stock: 25,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(productId);
    expect(res.body.data.slug).toBe(`honey-chilli-potato-${runId}`);
    expect(res.body.data.stock).toBe(25);
    expect(res.body.data.variants).toEqual(updatedVariants);
    expect(res.body.data.images[0].id).toBe(imageId);

    const inv = await prisma.inventoryItem.findUnique({ where: { product_id: productId } });
    // stock (25) + preserved reserved (2) = 27
    expect(inv?.quantity).toBe(27);
    expect(inv?.reserved).toBe(2);
  });

  it("rejects cross-vendor custom category assignments with 403 and leaves product unchanged", async () => {
    const before = await prisma.product.findUnique({ where: { id: productId } });

    const res = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({
        category_id: catFastFoodId,
        vendor_custom_category_id: otherVendorCustomCatId,
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);

    const after = await prisma.product.findUnique({ where: { id: productId } });
    expect(after?.vendor_custom_category_id).toBe(before?.vendor_custom_category_id);
    expect(after?.category_id).toBe(before?.category_id);
  });

  it("rolls back inventory modifications atomically when product update fails inside transaction", async () => {
    const beforeInv = await prisma.inventoryItem.findUnique({ where: { product_id: productId } });
    const beforeProd = await prisma.product.findUnique({ where: { id: productId } });

    const spy = jest
      .spyOn(productRepo, "updateProduct")
      .mockRejectedValueOnce(new Error("Simulated DB constraint failure mid-transaction"));

    const fakeReq = { headers: {}, ip: "127.0.0.1" } as any;
    await expect(
      productService.update(
        vendorUserId,
        productId,
        { stock: 99, price: 350 },
        fakeReq,
      ),
    ).rejects.toThrow("Simulated DB constraint failure mid-transaction");

    spy.mockRestore();

    const afterInv = await prisma.inventoryItem.findUnique({ where: { product_id: productId } });
    const afterProd = await prisma.product.findUnique({ where: { id: productId } });
    expect(afterInv?.quantity).toBe(beforeInv?.quantity);
    expect(afterProd?.stock).toBe(beforeProd?.stock);
    expect(Number(afterProd?.price)).toBe(Number(beforeProd?.price));
  });
});
