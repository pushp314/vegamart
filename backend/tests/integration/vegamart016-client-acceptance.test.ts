import crypto from "node:crypto";
import sharp from "sharp";
import request from "supertest";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { ROLES } from "../../src/constants/roles";
import { signAccessToken } from "../../src/services/token.service";

describe("VEGAMART-016 — Client Feedback Acceptance Suite (Real Test DB, Multi-Vendor)", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const adminUserId = crypto.randomUUID();
  const vendorAUserId = crypto.randomUUID();
  const vendorBUserId = crypto.randomUUID();
  const customerUserId = crypto.randomUUID();

  const adminSessionId = crypto.randomUUID();
  const vendorASessionId = crypto.randomUUID();
  const vendorBSessionId = crypto.randomUUID();
  const customerSessionId = crypto.randomUUID();

  const catFastFoodId = crypto.randomUUID();
  const catBeveragesId = crypto.randomUUID();
  const vendorAId = crypto.randomUUID();
  const vendorBId = crypto.randomUUID();
  const vendorASlug = `bistro-alpha-${runId}`;
  const vendorBSlug = `brew-beta-${runId}`;
  const addressId = crypto.randomUUID();

  let adminToken = "";
  let vendorAToken = "";
  let vendorBToken = "";
  let customerToken = "";

  let customCatA1Id = "";
  let customCatA2Id = "";
  let createdProductAId = "";
  let tempDeletedProductId = "";
  let vendorBProductId = "";
  let prodAImg1Id = "";
  let prodAImg2Id = "";
  let createdOrderId = "";

  const prodAImg1Url = "https://cdn.example.com/p-img-1.jpg";
  const prodAImg2Url = "https://cdn.example.com/p-img-2.jpg";

  beforeAll(async () => {
    const [adminRole, vendorRole, customerRole] = await Promise.all([
      prisma.role.findFirst({ where: { slug: "admin" } }).then(
        (r) => r ?? prisma.role.create({ data: { name: "Admin", slug: "admin" } }),
      ),
      prisma.role.findFirst({ where: { slug: "vendor" } }).then(
        (r) => r ?? prisma.role.create({ data: { name: "Vendor", slug: "vendor" } }),
      ),
      prisma.role.findFirst({ where: { slug: "customer" } }).then(
        (r) => r ?? prisma.role.create({ data: { name: "Customer", slug: "customer" } }),
      ),
    ]);

    await prisma.user.createMany({
      data: [
        {
          id: adminUserId,
          role_id: adminRole.id,
          name: `Accept Admin ${runId}`,
          email: `acc_adm_${runId}@test.local`,
          phone: `980${Math.floor(1000000 + Math.random() * 8999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: vendorAUserId,
          role_id: vendorRole.id,
          name: `Accept Vendor A ${runId}`,
          email: `acc_va_${runId}@test.local`,
          phone: `981${Math.floor(1000000 + Math.random() * 8999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: vendorBUserId,
          role_id: vendorRole.id,
          name: `Accept Vendor B ${runId}`,
          email: `acc_vb_${runId}@test.local`,
          phone: `982${Math.floor(1000000 + Math.random() * 8999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: customerUserId,
          role_id: customerRole.id,
          name: `Accept Customer ${runId}`,
          email: `acc_cu_${runId}@test.local`,
          phone: `983${Math.floor(1000000 + Math.random() * 8999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
      ],
    });

    await prisma.session.createMany({
      data: [
        { id: adminSessionId, user_id: adminUserId, is_active: true, expires_at: new Date(Date.now() + 3600_000) },
        { id: vendorASessionId, user_id: vendorAUserId, is_active: true, expires_at: new Date(Date.now() + 3600_000) },
        { id: vendorBSessionId, user_id: vendorBUserId, is_active: true, expires_at: new Date(Date.now() + 3600_000) },
        { id: customerSessionId, user_id: customerUserId, is_active: true, expires_at: new Date(Date.now() + 3600_000) },
      ],
    });

    await prisma.category.createMany({
      data: [
        {
          id: catFastFoodId,
          name: `Fast Food Accept ${runId}`,
          slug: `fast-food-acc-${runId}`,
          image_url: "https://cdn.example.com/cat-ff.jpg",
          is_active: true,
        },
        {
          id: catBeveragesId,
          name: `Beverages Accept ${runId}`,
          slug: `beverages-acc-${runId}`,
          image_url: "https://cdn.example.com/cat-bev.jpg",
          is_active: true,
        },
      ],
    });

    await prisma.vendorProfile.createMany({
      data: [
        {
          id: vendorAId,
          user_id: vendorAUserId,
          business_name: `Alpha Bistro ${runId}`,
          slug: vendorASlug,
          category_id: catFastFoodId,
          category: `Fast Food Accept ${runId}`,
          address: "100 Indiranagar 100ft Rd",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560038",
          latitude: 12.9716,
          longitude: 77.5946,
          delivery_radius_km: 15,
          provides_delivery: true,
          delivery_fee: 20,
          delivery_options: ["Shop Direct Delivery", "Self Pickup"],
          delivery_configs: {
            shop_delivery: { enabled: true, cod_enabled: true, delivery_fee: 20, min_order: 0 },
            self_pickup: { enabled: true, cod_enabled: true },
          },
          status: "APPROVED",
          is_verified: true,
          is_open: true,
          personal_store_enabled: false,
        },
        {
          id: vendorBId,
          user_id: vendorBUserId,
          business_name: `Beta Roasters ${runId}`,
          slug: vendorBSlug,
          category_id: catBeveragesId,
          category: `Beverages Accept ${runId}`,
          address: "200 Koramangala 4th Block",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560034",
          latitude: 12.9352,
          longitude: 77.6245,
          delivery_radius_km: 15,
          provides_delivery: true,
          delivery_fee: 30,
          status: "APPROVED",
          is_verified: true,
          is_open: true,
          personal_store_enabled: false,
        },
      ],
    });

    await prisma.address.create({
      data: {
        id: addressId,
        user_id: customerUserId,
        label: "Home",
        full_address: "123 Domlur Flyover",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560071",
        latitude: 12.9611,
        longitude: 77.6387,
        is_default: true,
      },
    });

    // Seed one product on Vendor B for cross-vendor tests & filter separation
    vendorBProductId = crypto.randomUUID();
    await prisma.product.create({
      data: {
        id: vendorBProductId,
        vendor_id: vendorBId,
        category_id: catBeveragesId,
        name: `Cold Espresso ${runId}`,
        slug: `cold-espresso-${runId}`,
        price: 150,
        mrp: 180,
        unit: "250 ml",
        stock: 25,
        total_stock: 25,
        is_active: true,
        is_available: true,
      },
    });

    adminToken = signAccessToken({
      sub: adminUserId,
      email: `acc_adm_${runId}@test.local`,
      role: ROLES.ADMIN,
      session_id: adminSessionId,
    });
    vendorAToken = signAccessToken({
      sub: vendorAUserId,
      email: `acc_va_${runId}@test.local`,
      role: ROLES.VENDOR,
      session_id: vendorASessionId,
    });
    vendorBToken = signAccessToken({
      sub: vendorBUserId,
      email: `acc_vb_${runId}@test.local`,
      role: ROLES.VENDOR,
      session_id: vendorBSessionId,
    });
    customerToken = signAccessToken({
      sub: customerUserId,
      email: `acc_cu_${runId}@test.local`,
      role: ROLES.CUSTOMER,
      session_id: customerSessionId,
    });
  });

  afterAll(async () => {
    if (createdOrderId) {
      await prisma.orderItem.deleteMany({ where: { order_id: createdOrderId } }).catch(() => {});
      await prisma.order.deleteMany({ where: { id: createdOrderId } }).catch(() => {});
    }
    const cart = await prisma.cart.findUnique({ where: { user_id: customerUserId } }).catch(() => null);
    if (cart) {
      await prisma.cartItem.deleteMany({ where: { cart_id: cart.id } }).catch(() => {});
      await prisma.cart.delete({ where: { id: cart.id } }).catch(() => {});
    }
    const prodIds = [createdProductAId, tempDeletedProductId, vendorBProductId].filter(Boolean);
    if (prodIds.length > 0) {
      await prisma.inventoryItem.deleteMany({ where: { product_id: { in: prodIds } } }).catch(() => {});
      await prisma.productImage.deleteMany({ where: { product_id: { in: prodIds } } }).catch(() => {});
      await prisma.product.deleteMany({ where: { id: { in: prodIds } } }).catch(() => {});
    }
    await prisma.vendorSocialLink
      .deleteMany({ where: { vendor_id: { in: [vendorAId, vendorBId] } } })
      .catch(() => {});
    await prisma.vendorCustomCategory
      .deleteMany({ where: { vendor_id: { in: [vendorAId, vendorBId] } } })
      .catch(() => {});
    await prisma.address.deleteMany({ where: { id: addressId } }).catch(() => {});
    await prisma.vendorProfile
      .deleteMany({ where: { id: { in: [vendorAId, vendorBId] } } })
      .catch(() => {});
    await prisma.category
      .deleteMany({ where: { id: { in: [catFastFoodId, catBeveragesId] } } })
      .catch(() => {});
    await prisma.session
      .deleteMany({
        where: { id: { in: [adminSessionId, vendorASessionId, vendorBSessionId, customerSessionId] } },
      })
      .catch(() => {});
    await prisma.user
      .deleteMany({ where: { id: { in: [adminUserId, vendorAUserId, vendorBUserId, customerUserId] } } })
      .catch(() => {});
    await prisma.$disconnect();
  });

  it("1. PRODUCTS: creates, edits (marketplace + custom category, variants, stock, price), verifies product detail, and deletes", async () => {
    const cat1Res = await request(app)
      .post("/api/v1/vendors/me/custom-categories")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ name: "Appetizers" });
    expect(cat1Res.status).toBe(201);
    customCatA1Id = cat1Res.body.data.id;

    const cat2Res = await request(app)
      .post("/api/v1/vendors/me/custom-categories")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ name: "Chef Specials" });
    expect(cat2Res.status).toBe(201);
    customCatA2Id = cat2Res.body.data.id;

    // Create product
    const createRes = await request(app)
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({
        name: `Honey Chilli Potato ${runId}`,
        category_id: catBeveragesId, // initially wrong category
        vendor_custom_category_id: customCatA1Id,
        description: "Crispy fries\n\nGlazed sweet chilli",
        price: 180,
        mrp: 220,
        unit: "Half",
        variants: [
          { unit: "Half", price: 180, mrp: 220 },
          { unit: "Full", price: 240, mrp: 280 },
        ],
        stock: 15,
      });
    expect(createRes.status).toBe(201);
    createdProductAId = createRes.body.data.id;

    // Attach 2 images
    const imgRes = await request(app)
      .post(`/api/v1/products/${createdProductAId}/images`)
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({
        images: [
          { url: prodAImg1Url, is_primary: true },
          { url: prodAImg2Url, is_primary: false },
        ],
      });
    expect(imgRes.status).toBe(200);
    prodAImg1Id = imgRes.body.data.images[0].id;
    prodAImg2Id = imgRes.body.data.images[1].id;
    expect(prodAImg1Id).toBeTruthy();
    expect(prodAImg2Id).toBeTruthy();

    // Edit product: fix marketplace category to Fast Food, move custom category, update stock/price/variants
    const editRes = await request(app)
      .patch(`/api/v1/products/${createdProductAId}`)
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({
        category_id: catFastFoodId,
        vendor_custom_category_id: customCatA2Id,
        price: 190,
        stock: 20,
        variants: [
          { unit: "Half", price: 190, mrp: 220 },
          { unit: "Full", price: 240, mrp: 290 },
        ],
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.category_id).toBe(catFastFoodId);
    expect(editRes.body.data.vendor_custom_category_id).toBe(customCatA2Id);
    expect(editRes.body.data.stock).toBe(20);
    expect(Number(editRes.body.data.price)).toBe(190);

    // Clear custom category independently (regression check for Malformed query)
    const clearCustomRes = await request(app)
      .patch(`/api/v1/products/${createdProductAId}`)
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ category_id: catFastFoodId, vendor_custom_category_id: null });
    expect(clearCustomRes.status).toBe(200);
    expect(clearCustomRes.body.data.vendor_custom_category_id).toBeNull();

    // Re-assign custom category A2 for subsequent storefront filter & cart tests
    const reassignRes = await request(app)
      .patch(`/api/v1/products/${createdProductAId}`)
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ category_id: catFastFoodId, vendor_custom_category_id: customCatA2Id });
    expect(reassignRes.status).toBe(200);

    // Verify product detail + category endpoints agree cleanly
    const detailRes = await request(app).get(`/api/v1/products/${createdProductAId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.category_id).toBe(catFastFoodId);
    const catDetail = await request(app).get(`/api/v1/categories/${detailRes.body.data.category_id}`);
    expect(catDetail.status).toBe(200);
    expect(catDetail.body.data.name).toBe(`Fast Food Accept ${runId}`);

    // Create + Delete temporary product
    const tempCreate = await request(app)
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({
        name: `Temp Item ${runId}`,
        category_id: catFastFoodId,
        price: 50,
        mrp: 60,
        unit: "1 pc",
        stock: 5,
      });
    expect(tempCreate.status).toBe(201);
    tempDeletedProductId = tempCreate.body.data.id;

    const delRes = await request(app)
      .delete(`/api/v1/products/${tempDeletedProductId}`)
      .set("Authorization", `Bearer ${vendorAToken}`);
    expect(delRes.status).toBe(204);

    const getDeleted = await request(app).get(`/api/v1/products/${tempDeletedProductId}`);
    expect(getDeleted.status).toBe(404);
  });

  it("2. SOCIAL MEDIA: manages links via vendor API, reflects on public storefront API, and blocks cross-vendor edits", async () => {
    const ig = await request(app)
      .post("/api/v1/vendors/me/social-links")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ platform: "instagram", label: "Instagram", url: "https://instagram.com/alphabistro", is_active: true });
    expect(ig.status).toBe(201);

    const wa = await request(app)
      .post("/api/v1/vendors/me/social-links")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ platform: "whatsapp", label: "Order Chat", url: "https://wa.me/919999999999", is_active: true });
    expect(wa.status).toBe(201);

    const hiddenX = await request(app)
      .post("/api/v1/vendors/me/social-links")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ platform: "x", label: "Hidden X", url: "https://x.com/hidden", is_active: false });
    expect(hiddenX.status).toBe(201);

    // Reorder WA ahead of IG
    const reorder = await request(app)
      .patch("/api/v1/vendors/me/social-links/reorder")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ link_ids: [wa.body.data.id, ig.body.data.id] });
    expect(reorder.status).toBe(200);

    // Cross-vendor edit blocked (403)
    const crossEdit = await request(app)
      .patch(`/api/v1/vendors/me/social-links/${ig.body.data.id}`)
      .set("Authorization", `Bearer ${vendorBToken}`)
      .send({ url: "https://evil.com" });
    expect(crossEdit.status).toBe(403);

    // Public storefront endpoint returns ONLY enabled links in sort_order (accessible from both vendor details & personal store slug)
    const slugVendorRes = await request(app).get(`/api/v1/vendors/by-slug/${vendorASlug}`);
    expect(slugVendorRes.status).toBe(200);
    const pubLinksRes = await request(app).get(`/api/v1/vendors/${slugVendorRes.body.data.id}/social-links`);
    expect(pubLinksRes.status).toBe(200);
    expect(pubLinksRes.body.data).toHaveLength(2);
    expect(pubLinksRes.body.data[0].id).toBe(wa.body.data.id);
    expect(pubLinksRes.body.data[1].id).toBe(ig.body.data.id);
  });

  it("3. FILTERS: combines category, budget, search, pagination, and vendor isolation", async () => {
    const budget100 = await request(app).get(
      `/api/v1/products?vendor_category_id=${catFastFoodId}&max_price=100`,
    );
    expect(budget100.status).toBe(200);
    expect(
      (budget100.body.data as Array<{ id: string }>).some((p) => p.id === createdProductAId),
    ).toBe(false);

    const combined = await request(app).get(
      `/api/v1/products?vendor_id=${vendorAId}&vendor_custom_category_id=${customCatA2Id}&max_price=200&q=Potato`,
    );
    expect(combined.status).toBe(200);
    expect(combined.body.data).toHaveLength(1);
    expect(combined.body.data[0].id).toBe(createdProductAId);

    // Clear filter (no max_price, vendorB fallback product-categories)
    const fallbackCats = await request(app).get(`/api/v1/vendors/${vendorBId}/product-categories`);
    expect(fallbackCats.status).toBe(200);
    expect(fallbackCats.body.data).toHaveLength(1);
    expect(fallbackCats.body.data[0].id).toBe(catBeveragesId);
  });

  it("4. PERSONAL STORE: admin activation/deactivation, distinct manifests, and valid 192/512 PNG icons", async () => {
    // Non-admin rejected
    const forbidden = await request(app)
      .patch(`/api/v1/admin/vendors/${vendorAId}/personal-store`)
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ personal_store_enabled: true });
    expect(forbidden.status).toBe(403);

    // Admin enables Vendor A & Vendor B
    for (const vid of [vendorAId, vendorBId]) {
      const enable = await request(app)
        .patch(`/api/v1/admin/vendors/${vid}/personal-store`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ personal_store_enabled: true });
      expect(enable.status).toBe(200);
      expect(enable.body.data.personal_store_eligible).toBe(true);
    }

    const [mA, mB] = await Promise.all([
      request(app).get(`/api/v1/vendors/by-slug/${vendorASlug}/manifest.webmanifest`),
      request(app).get(`/api/v1/vendors/by-slug/${vendorBSlug}/manifest.webmanifest`),
    ]);
    expect(mA.status).toBe(200);
    expect(mB.status).toBe(200);
    expect(mA.body.id).toBe(`/store/${vendorASlug}/`);
    expect(mB.body.id).toBe(`/store/${vendorBSlug}/`);
    expect(mA.body.id).not.toBe(mB.body.id);
    expect(mA.body.name).toBe(`Alpha Bistro ${runId}`);
    expect(mB.body.name).toBe(`Beta Roasters ${runId}`);
    expect(mA.body.icons.every((i: { src: string }) => !i.src.includes("/icons/"))).toBe(true);

    // Fetch real generated PNG icons for both vendors
    const [iconA, iconB] = await Promise.all([
      request(app)
        .get(`/api/v1/vendors/by-slug/${vendorASlug}/icon?size=192&purpose=maskable`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => cb(null, Buffer.concat(chunks)));
        }),
      request(app)
        .get(`/api/v1/vendors/by-slug/${vendorBSlug}/icon?size=512&purpose=any`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => cb(null, Buffer.concat(chunks)));
        }),
    ]);
    expect(iconA.status).toBe(200);
    expect(iconB.status).toBe(200);
    const metaA = await sharp(iconA.body).metadata();
    const metaB = await sharp(iconB.body).metadata();
    expect(metaA.width).toBe(192);
    expect(metaB.width).toBe(512);
    expect(Buffer.compare(iconA.body, iconB.body)).not.toBe(0);

    // Admin deactivates Vendor B -> manifest & icon immediately return 404
    const disableB = await request(app)
      .patch(`/api/v1/admin/vendors/${vendorBId}/personal-store`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ personal_store_enabled: false });
    expect(disableB.status).toBe(200);
    const mBDisabled = await request(app).get(`/api/v1/vendors/by-slug/${vendorBSlug}/manifest.webmanifest`);
    const iconBDisabled = await request(app).get(`/api/v1/vendors/by-slug/${vendorBSlug}/icon?size=192`);
    expect(mBDisabled.status).toBe(404);
    expect(iconBDisabled.status).toBe(404);
  });

  it("5. SHOPPING: cart add/update, variant price consistency, cross-vendor blocking, checkout, and stock reservation", async () => {
    // Customer adds Vendor A product with variant "Full" (₹240) & selected 2nd image
    const addRes = await request(app)
      .post("/api/v1/cart/items")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        product_id: createdProductAId,
        quantity: 1,
        selected_unit: "Full",
        selected_image_id: prodAImg2Id,
        selected_image_url: prodAImg2Url,
      });
    expect(addRes.status).toBe(200);
    const itemId = addRes.body.data.items[0].id;

    // Update quantity -> 2
    const qtyRes = await request(app)
      .patch(`/api/v1/cart/items/${itemId}`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ quantity: 2 });
    expect(qtyRes.status).toBe(200);
    expect(qtyRes.body.data.items[0].quantity).toBe(2);

    // Cross-vendor isolation: cannot place order inside Vendor A storefront with Vendor B item
    const crossOrder = await request(app)
      .post("/api/v1/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        vendor_id: vendorAId,
        address_id: addressId,
        payment_method: "COD",
        items: [{ product_id: vendorBProductId, quantity: 1 }],
      });
    expect(crossOrder.status).toBe(400);
    expect(crossOrder.body.error.code).toBe("CROSS_VENDOR_CART_NOT_ALLOWED");

    // Checkout preview confirms variant "Full" price (₹240 * 2 = ₹480) + delivery ₹20
    const previewRes = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        vendor_id: vendorAId,
        address_id: addressId,
        delivery_slot: "Shop Direct Delivery",
        payment_method: "COD",
        items: [
          {
            product_id: createdProductAId,
            quantity: 2,
            selected_unit: "Full",
            selected_image_id: prodAImg2Id,
            selected_image_url: prodAImg2Url,
          },
        ],
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.items_subtotal).toBe(480);

    // Place order & verify stock reservation + scoped order history
    const placeRes = await request(app)
      .post("/api/v1/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        vendor_id: vendorAId,
        address_id: addressId,
        delivery_slot: "Shop Direct Delivery",
        payment_method: "COD",
        idempotency_key: `acc-order-${runId}`,
        items: [
          {
            product_id: createdProductAId,
            quantity: 2,
            selected_unit: "Full",
            selected_image_id: prodAImg2Id,
            selected_image_url: prodAImg2Url,
          },
        ],
      });
    expect([200, 201]).toContain(placeRes.status);
    createdOrderId =
      placeRes.body.data.orders?.[0]?.order?.id ??
      placeRes.body.data.orders?.[0]?.id ??
      placeRes.body.data.id;
    expect(createdOrderId).toBeTruthy();

    const prodAfter = await prisma.product.findUnique({ where: { id: createdProductAId } });
    const invAfter = await prisma.inventoryItem.findUnique({ where: { product_id: createdProductAId } });
    expect(prodAfter?.stock).toBe(18); // 20 - 2
    expect(invAfter?.reserved).toBe(2);

    const ordersA = await request(app)
      .get(`/api/v1/orders?vendor_id=${vendorAId}`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(ordersA.status).toBe(200);
    const matchingMaster = (
      ordersA.body.data as Array<{
        id: string;
        sub_orders?: Array<{ id: string }>;
        vendors?: Array<{ id: string }>;
        items?: Array<{ image_url?: string }>;
      }>
    ).find((m) => m.sub_orders?.some((o) => o.id === createdOrderId));
    expect(matchingMaster).toBeTruthy();
    expect(matchingMaster?.vendors?.[0]?.id).toBe(vendorAId);
    expect(matchingMaster?.items?.[0]?.image_url).toBe(prodAImg2Url);

    const orderDetailA = await request(app)
      .get(`/api/v1/orders/${createdOrderId}?vendor_id=${vendorAId}`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(orderDetailA.status).toBe(200);

    const orderDetailCrossVendor = await request(app)
      .get(`/api/v1/orders/${createdOrderId}?vendor_id=${vendorBId}`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(orderDetailCrossVendor.status).toBe(404);

    const ordersB = await request(app)
      .get(`/api/v1/orders?vendor_id=${vendorBId}`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(ordersB.status).toBe(200);
    expect(
      (ordersB.body.data as Array<{ sub_orders?: Array<{ id: string }> }>).some((m) =>
        m.sub_orders?.some((o) => o.id === createdOrderId),
      ),
    ).toBe(false);
  });
});
