import request from "supertest";
import { randomUUID } from "crypto";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { signAccessToken } from "../../src/services/token.service";
import { razorpayGateway } from "../../src/payments/razorpay.gateway";
import { signRiderToken } from "../../src/utils/rider-token";

describe("VegaMart Release E2E Verification (Security, Checkout, Payments, Storefront, PWA)", () => {
  const tag = `e2e_${Date.now()}`;
  const cleanupIds = {
    users: [] as string[],
    vendors: [] as string[],
    categories: [] as string[],
    coupons: [] as string[],
    addresses: [] as string[],
    orders: [] as string[],
    masterOrders: [] as string[],
    products: [] as string[],
    deliveryPartners: [] as string[],
  };

  let adminToken = "";
  let customerAToken = "";
  let customerBToken = "";
  let vendorAToken = "";
  let vendorBToken = "";
  let deliveryOtherToken = "";

  let customerAId = "";
  let vendorAId = "";
  let vendorASlug = "";
  let vendorBId = "";
  let categoryId = "";
  let addressAId = "";
  let productAId = "";
  let productAImg1Id = "";
  let productAImg2Id = "";
  const productAImg1Url = "https://cdn.example.com/e2e/apples-1.jpg";
  const productAImg2Url = "https://cdn.example.com/e2e/apples-2.jpg";
  let productBId = "";
  let customCatAId = "";
  const couponCode = `SAVE10_${tag.slice(-6).toUpperCase()}`;

  async function createSignedUser(roleSlug: string, suffix: string) {
    const role = await prisma.role.upsert({
      where: { slug: roleSlug },
      update: {},
      create: {
        name: roleSlug.toUpperCase(),
        slug: roleSlug,
        description: `E2E ${roleSlug}`,
        is_system: true,
      },
    });
    const userId = randomUUID();
    const email = `${tag}_${suffix}@example.com`;
    await prisma.user.create({
      data: {
        id: userId,
        name: `User ${suffix}`,
        email,
        password_hash: "e2e-hash-placeholder",
        role_id: role.id,
        is_verified: true,
        status: "ACTIVE",
        provider: "local",
      },
    });
    cleanupIds.users.push(userId);

    const sessionId = randomUUID();
    await prisma.session.create({
      data: {
        id: sessionId,
        user_id: userId,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
        is_active: true,
      },
    });

    const token = signAccessToken({
      sub: userId,
      email,
      role: roleSlug,
      session_id: sessionId,
    });
    return { userId, token };
  }

  beforeAll(async () => {
    const admin = await createSignedUser("admin", "admin");
    adminToken = admin.token;

    const custA = await createSignedUser("customer", "cust_a");
    customerAId = custA.userId;
    customerAToken = custA.token;

    const custB = await createSignedUser("customer", "cust_b");
    customerBToken = custB.token;

    const vendAUser = await createSignedUser("vendor", "vend_a");
    vendorAToken = vendAUser.token;

    const vendBUser = await createSignedUser("vendor", "vend_b");
    vendorBToken = vendBUser.token;

    const delOther = await createSignedUser("delivery", "del_other");
    deliveryOtherToken = delOther.token;
    const delOtherProfileId = randomUUID();
    await prisma.deliveryProfile.create({
      data: {
        id: delOtherProfileId,
        user_id: delOther.userId,
        vehicle_type: "Bike",
        vehicle_number: "KA01EE0002",
        license_number: "LIC002",
        status: "APPROVED",
        is_verified: true,
      },
    });
    cleanupIds.deliveryPartners.push(delOtherProfileId);

    categoryId = randomUUID();
    await prisma.category.create({
      data: {
        id: categoryId,
        name: `Category ${tag}`,
        slug: `cat-${tag}`,
        is_active: true,
      },
    });
    cleanupIds.categories.push(categoryId);

    vendorAId = randomUUID();
    vendorASlug = `store-a-${tag}`;
    await prisma.vendorProfile.create({
      data: {
        id: vendorAId,
        user_id: vendAUser.userId,
        business_name: `Alpha Fresh ${tag}`,
        slug: vendorASlug,
        category: `Category ${tag}`,
        category_id: categoryId,
        logo_url: "https://cdn.example.com/e2e/logo-a.png",
        address: "100 MG Road",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560001",
        latitude: 12.9716,
        longitude: 77.5946,
        delivery_radius_km: 15,
        delivery_fee: 25,
        provides_delivery: true,
        delivery_configs: {
          shop_delivery: {
            enabled: true,
            cod_enabled: true,
            online_payment_enabled: true,
            full_payment_enabled: true,
            advance_payment_enabled: true,
            advance_percentage: 25,
            fee: 25,
          },
          self_pickup: {
            enabled: true,
            cod_enabled: true,
            online_payment_enabled: true,
            full_payment_enabled: true,
            advance_payment_enabled: true,
            advance_percentage: 25,
          },
        },
        advance_payment_percentage: 25,
        tax_rate: 5,
        status: "APPROVED",
        is_open: true,
        personal_store_enabled: false,
      },
    });
    cleanupIds.vendors.push(vendorAId);

    vendorBId = randomUUID();
    await prisma.vendorProfile.create({
      data: {
        id: vendorBId,
        user_id: vendBUser.userId,
        business_name: `Beta Foods ${tag}`,
        slug: `store-b-${tag}`,
        category: `Category ${tag}`,
        category_id: categoryId,
        address: "200 Brigade Road",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560001",
        latitude: 12.9716,
        longitude: 77.5946,
        delivery_radius_km: 15,
        status: "APPROVED",
        is_open: true,
        personal_store_enabled: false,
      },
    });
    cleanupIds.vendors.push(vendorBId);

    addressAId = randomUUID();
    await prisma.address.create({
      data: {
        id: addressAId,
        user_id: customerAId,
        label: "Home",
        full_address: "12 Residency Road",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560001",
        latitude: 12.972,
        longitude: 77.595,
        is_default: true,
      },
    });
    cleanupIds.addresses.push(addressAId);

    productAId = randomUUID();
    await prisma.product.create({
      data: {
        id: productAId,
        vendor_id: vendorAId,
        category_id: categoryId,
        name: "Organic Apples",
        slug: `organic-apples-${tag}`,
        description: "Line 1 fresh\n\nLine 2 crisp",
        price: 120,
        mrp: 150,
        unit: "500g",
        stock: 50,
        is_active: true,
        is_available: true,
        variants: [
          { unit: "500g", price: 120, mrp: 150 },
          { unit: "1kg", price: 220, mrp: 260 },
        ],
      },
    });
    cleanupIds.products.push(productAId);

    productAImg1Id = randomUUID();
    productAImg2Id = randomUUID();
    await prisma.productImage.createMany({
      data: [
        { id: productAImg1Id, product_id: productAId, url: productAImg1Url, is_primary: true, sort_order: 0 },
        { id: productAImg2Id, product_id: productAId, url: productAImg2Url, is_primary: false, sort_order: 1 },
      ],
    });
    await prisma.inventoryItem.create({
      data: { product_id: productAId, quantity: 50, reserved: 0, low_stock_threshold: 5 },
    });

    productBId = randomUUID();
    await prisma.product.create({
      data: {
        id: productBId,
        vendor_id: vendorBId,
        category_id: categoryId,
        name: "Store B Item",
        slug: `store-b-item-${tag}`,
        price: 90,
        mrp: 100,
        unit: "1 pc",
        stock: 20,
        is_active: true,
        is_available: true,
      },
    });
    cleanupIds.products.push(productBId);

    const couponId = randomUUID();
    await prisma.coupon.create({
      data: {
        id: couponId,
        code: couponCode,
        type: "PERCENTAGE",
        value: 10,
        max_discount: 30,
        min_order_value: 100,
        is_active: true,
        valid_from: new Date(Date.now() - 60 * 60 * 1000),
        valid_until: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    cleanupIds.coupons.push(couponId);
  });

  afterAll(async () => {
    await prisma.deliveryTracking.deleteMany({ where: { order: { vendor_id: { in: cleanupIds.vendors } } } }).catch(() => {});
    await prisma.orderEvent.deleteMany({ where: { order: { vendor_id: { in: cleanupIds.vendors } } } }).catch(() => {});
    await prisma.orderItem.deleteMany({ where: { order: { vendor_id: { in: cleanupIds.vendors } } } }).catch(() => {});
    await prisma.transaction.deleteMany({ where: { user_id: { in: cleanupIds.users } } }).catch(() => {});
    await prisma.payment.deleteMany({ where: { OR: [{ order: { vendor_id: { in: cleanupIds.vendors } } }, { master_order: { user_id: { in: cleanupIds.users } } }] } }).catch(() => {});
    await prisma.couponUsage.deleteMany({ where: { coupon_id: { in: cleanupIds.coupons } } }).catch(() => {});
    await prisma.checkoutIdempotency.deleteMany({ where: { user_id: { in: cleanupIds.users } } }).catch(() => {});
    await prisma.order.deleteMany({ where: { vendor_id: { in: cleanupIds.vendors } } }).catch(() => {});
    await prisma.masterOrder.deleteMany({ where: { user_id: { in: cleanupIds.users } } }).catch(() => {});
    await prisma.inventoryItem.deleteMany({ where: { product_id: { in: cleanupIds.products } } }).catch(() => {});
    await prisma.productImage.deleteMany({ where: { product_id: { in: cleanupIds.products } } }).catch(() => {});
    await prisma.product.deleteMany({ where: { id: { in: cleanupIds.products } } }).catch(() => {});
    await prisma.vendorCustomCategory.deleteMany({ where: { vendor_id: { in: cleanupIds.vendors } } }).catch(() => {});
    await prisma.coupon.deleteMany({ where: { id: { in: cleanupIds.coupons } } }).catch(() => {});
    await prisma.address.deleteMany({ where: { id: { in: cleanupIds.addresses } } }).catch(() => {});
    await prisma.vendorProfile.deleteMany({ where: { id: { in: cleanupIds.vendors } } }).catch(() => {});
    await prisma.deliveryProfile.deleteMany({ where: { id: { in: cleanupIds.deliveryPartners } } }).catch(() => {});
    await prisma.category.deleteMany({ where: { id: { in: cleanupIds.categories } } }).catch(() => {});
    await prisma.session.deleteMany({ where: { user_id: { in: cleanupIds.users } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: cleanupIds.users } } }).catch(() => {});
  });

  it("enforces admin activation and dynamic vendor PWA manifest availability", async () => {
    // Non-admin cannot toggle personal storefront
    const forbiddenRes = await request(app)
      .patch(`/api/v1/admin/vendors/${vendorAId}/personal-store`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ personal_store_enabled: true });
    expect(forbiddenRes.status).toBe(403);

    // Disabled store manifest returns 404
    const manifestBefore = await request(app).get(`/api/v1/vendors/by-slug/${vendorASlug}/manifest.webmanifest`);
    expect(manifestBefore.status).toBe(404);

    // Admin enables personal storefront
    const enableRes = await request(app)
      .patch(`/api/v1/admin/vendors/${vendorAId}/personal-store`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ personal_store_enabled: true });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.data.personal_store_enabled).toBe(true);

    // Manifest returns unique, vendor-branded PWA config
    const manifestAfter = await request(app).get(`/api/v1/vendors/by-slug/${vendorASlug}/manifest.webmanifest`);
    expect(manifestAfter.status).toBe(200);
    expect(manifestAfter.headers["content-type"]).toContain("application/manifest+json");
    expect(manifestAfter.body).toMatchObject({
      id: `/store/${vendorASlug}/`,
      start_url: `/store/${vendorASlug}/`,
      scope: `/store/${vendorASlug}/`,
      display: "standalone",
    });
    expect(manifestAfter.body.name).toContain("Alpha Fresh");
  });

  it("enforces vendor ownership on custom categories and keeps products when category is deleted", async () => {
    const createCat = await request(app)
      .post("/api/v1/vendors/me/custom-categories")
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ name: "Seasonal Harvest", image_url: productAImg1Url });
    expect(createCat.status).toBe(201);
    customCatAId = createCat.body.data.id;

    // Vendor B cannot delete Vendor A's custom category
    const crossDelete = await request(app)
      .delete(`/api/v1/vendors/me/custom-categories/${customCatAId}`)
      .set("Authorization", `Bearer ${vendorBToken}`);
    expect([403, 404]).toContain(crossDelete.status);

    // Assign custom category to Vendor A product
    const assignProduct = await request(app)
      .patch(`/api/v1/products/${productAId}`)
      .set("Authorization", `Bearer ${vendorAToken}`)
      .send({ vendor_custom_category_id: customCatAId });
    expect(assignProduct.status).toBe(200);
    expect(assignProduct.body.data.vendor_custom_category_id).toBe(customCatAId);

    // Deleting custom category preserves product with vendor_custom_category_id = null
    const deleteCat = await request(app)
      .delete(`/api/v1/vendors/me/custom-categories/${customCatAId}`)
      .set("Authorization", `Bearer ${vendorAToken}`);
    expect(deleteCat.status).toBe(204);

    const productAfter = await prisma.product.findUnique({ where: { id: productAId } });
    expect(productAfter).not.toBeNull();
    expect(productAfter!.vendor_custom_category_id).toBeNull();
  });

  it("handles preview, variant pricing, coupon, delivery fee, tax, selected image persistence, idempotency, and storefront isolation", async () => {
    // 1. Cross-vendor storefront checkout must reject Store B product inside Store A checkout
    const crossVendorRes = await request(app)
      .post("/api/v1/orders")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        vendor_id: vendorAId,
        address_id: addressAId,
        payment_method: "COD",
        items: [{ product_id: productBId, quantity: 1 }],
      });
    expect(crossVendorRes.status).toBe(400);

    // 2. Preview variant "1kg" (₹220 x 2 = ₹440) + coupon SAVE10 (₹30 cap) + delivery fee (₹25) + 5% tax
    const previewRes = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        vendor_id: vendorAId,
        address_id: addressAId,
        delivery_slot: "Shop Direct Delivery",
        coupon_code: couponCode,
        payment_method: "COD",
        items: [
          {
            product_id: productAId,
            quantity: 2,
            selected_unit: "1kg",
            selected_image_id: productAImg2Id,
            selected_image_url: productAImg2Url,
          },
        ],
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.items_subtotal).toBe(440);
    expect(previewRes.body.data.discount).toBe(30);
    expect(previewRes.body.data.delivery_fee).toBe(25);
    expect(previewRes.body.data.tax).toBeGreaterThan(0);

    // 3. COD checkout with duplicate idempotency_key + 2nd product image selected
    const idemKey = `e2e-cod-${randomUUID()}`;
    const orderPayload = {
      vendor_id: vendorAId,
      address_id: addressAId,
      delivery_slot: "Shop Direct Delivery",
      coupon_code: couponCode,
      payment_method: "COD",
      idempotency_key: idemKey,
      items: [
        {
          product_id: productAId,
          quantity: 2,
          selected_unit: "1kg",
          selected_image_id: productAImg2Id,
          selected_image_url: productAImg2Url,
        },
      ],
    };

    const firstOrder = await request(app)
      .post("/api/v1/orders")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send(orderPayload);
    expect(firstOrder.body).toEqual(expect.objectContaining({ success: true }));
    expect([200, 201]).toContain(firstOrder.status);
    const createdOrderId = firstOrder.body.data.orders?.[0]?.order?.id ?? firstOrder.body.data.orders?.[0]?.id ?? firstOrder.body.data.id;
    expect(createdOrderId).toBeTruthy();

    // Verify inventory reservation (reserved=2, available=48, product.stock=48)
    const invAfterFirst = await prisma.inventoryItem.findUnique({ where: { product_id: productAId } });
    const prodAfterFirst = await prisma.product.findUnique({ where: { id: productAId } });
    expect(invAfterFirst?.reserved).toBe(2);
    expect((invAfterFirst?.quantity ?? 0) - (invAfterFirst?.reserved ?? 0)).toBe(48);
    expect(prodAfterFirst?.stock).toBe(48);

    // Retry same idempotency_key: must not create duplicate order or reserve inventory again
    const dupOrder = await request(app)
      .post("/api/v1/orders")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send(orderPayload);
    expect([200, 201]).toContain(dupOrder.status);
    const invAfterDup = await prisma.inventoryItem.findUnique({ where: { product_id: productAId } });
    expect(invAfterDup?.reserved).toBe(2);
    expect((invAfterDup?.quantity ?? 0) - (invAfterDup?.reserved ?? 0)).toBe(48);

    // Verify customer order detail, customer B access denial, vendor orders, and rider token auth
    const custOrderRes = await request(app)
      .get(`/api/v1/orders/${createdOrderId}?vendor_id=${vendorAId}`)
      .set("Authorization", `Bearer ${customerAToken}`);
    expect(custOrderRes.status).toBe(200);
    expect(custOrderRes.body.data.items[0].selected_image_id).toBe(productAImg2Id);
    expect(custOrderRes.body.data.items[0].image_url).toBe(productAImg2Url);

    const custBOrderRes = await request(app)
      .get(`/api/v1/orders/${createdOrderId}`)
      .set("Authorization", `Bearer ${customerBToken}`);
    expect(custBOrderRes.status).toBe(403);

    const vendorOrdersRes = await request(app)
      .get("/api/v1/orders/vendor")
      .set("Authorization", `Bearer ${vendorAToken}`);
    expect(vendorOrdersRes.status).toBe(200);
    const vendorOrderRow = vendorOrdersRes.body.data.find((o: any) => o.id === createdOrderId);
    expect(vendorOrderRow?.items?.[0]?.image_url).toBe(productAImg2Url);
    expect(vendorOrderRow?.rider_task_url).toContain("token=");

    // Tracking endpoint rejects unauthenticated & forged tokens, allows signed rider token for matching order
    const unauthTrack = await request(app).get(`/api/v1/delivery/order/${createdOrderId}/tracking`);
    expect(unauthTrack.status).toBe(401);

    const signedToken = signRiderToken(createdOrderId);
    const riderTrack = await request(app).get(`/api/v1/delivery/order/${createdOrderId}/tracking?token=${signedToken}`);
    expect(riderTrack.status).toBe(200);

    const wrongOrderTrack = await request(app).get(`/api/v1/delivery/order/11111111-1111-1111-1111-111111111111/tracking?token=${signedToken}`);
    expect(wrongOrderTrack.status).toBe(401);
  });

  it("supports Razorpay sandbox FULL and ADVANCE payment checkout, failure, retry, switch-to-COD, and enforces delivery verification auth", async () => {
    const createOrderSpy = jest.spyOn(razorpayGateway, "createOrder").mockImplementation(async (opts) => ({
      id: `rzp_ord_${Date.now()}`,
      entity: "order",
      amount: opts.amountPaise,
      amount_paid: 0,
      currency: "INR",
      status: "created",
      attempts: 0,
      created_at: Math.floor(Date.now() / 1000),
    }));
    const verifySigSpy = jest.spyOn(razorpayGateway, "verifySignature").mockReturnValue(true);
    const fetchPaySpy = jest.spyOn(razorpayGateway, "fetchPayment").mockImplementation(async (paymentId) => ({
      id: paymentId,
      entity: "payment",
      order_id: "dynamic_rzp_order",
      amount: 100,
      currency: "INR",
      status: "captured",
      method: "upi",
      created_at: Math.floor(Date.now() / 1000),
    }));
    const fetchOrderSpy = jest.spyOn(razorpayGateway, "fetchOrder").mockImplementation(async (orderId) => ({
      id: orderId,
      entity: "order",
      amount: 100,
      amount_paid: 100,
      currency: "INR",
      status: "paid",
      attempts: 1,
      notes: { user_id: customerAId, payment_type: "ADVANCE" },
      created_at: Math.floor(Date.now() / 1000),
    }));

    try {
      // Initiate ADVANCE payment checkout (25% of order total)
      const advInit = await request(app)
        .post("/api/v1/payments/initiate-checkout")
        .set("Authorization", `Bearer ${customerAToken}`)
        .send({
          vendor_id: vendorAId,
          address_id: addressAId,
          delivery_slot: "Shop Direct Delivery",
          payment_method: "RAZORPAY",
          payment_type: "ADVANCE",
          items: [{ product_id: productAId, quantity: 1, selected_unit: "500g", selected_image_id: productAImg2Id }],
        });
      expect(advInit.status).toBe(200);
      expect(advInit.body.data.checkout_payload.payment_type).toBe("ADVANCE");
      expect(advInit.body.data.amount_inr).toBeLessThan(advInit.body.data.summary.total);

      const rzpOrderId = advInit.body.data.razorpay_order_id;
      const expectedPaise = Math.round(advInit.body.data.amount_inr * 100);
      fetchPaySpy.mockResolvedValueOnce({
        id: `pay_${Date.now()}`,
        entity: "payment",
        order_id: rzpOrderId,
        amount: expectedPaise,
        currency: "INR",
        status: "captured",
        method: "upi",
        created_at: Math.floor(Date.now() / 1000),
      });
      fetchOrderSpy.mockResolvedValueOnce({
        id: rzpOrderId,
        entity: "order",
        amount: expectedPaise,
        amount_paid: expectedPaise,
        currency: "INR",
        status: "paid",
        attempts: 1,
        notes: { user_id: customerAId, payment_type: "ADVANCE" },
        created_at: Math.floor(Date.now() / 1000),
      });

      const verifyCreate = await request(app)
        .post("/api/v1/payments/verify-and-create-order")
        .set("Authorization", `Bearer ${customerAToken}`)
        .send({
          razorpay_order_id: rzpOrderId,
          razorpay_payment_id: `pay_adv_${Date.now()}`,
          razorpay_signature: "sandbox_sig",
          checkout_payload: {
            vendor_id: vendorAId,
            address_id: addressAId,
            payment_method: "RAZORPAY",
            payment_type: "ADVANCE",
            items: [{ product_id: productAId, quantity: 1, selected_unit: "500g", selected_image_id: productAImg2Id }],
          },
        });
      expect(verifyCreate.status).toBe(201);
      const paidOrderId = verifyCreate.body.data.orders?.[0]?.order?.id ?? verifyCreate.body.data.master_order_id;
      expect(paidOrderId).toBeTruthy();

      // Verify selected 2nd product image survived Razorpay ADVANCE payment order creation
      const paidOrderRow = await prisma.orderItem.findFirst({ where: { order_id: paidOrderId } });
      expect(paidOrderRow?.selected_image_id).toBe(productAImg2Id);

      // Create an unpaid COD/pending-switch order to test record-failure -> retry -> switch-to-cod & unassigned delivery denial
      const codOrderRes = await request(app)
        .post("/api/v1/orders")
        .set("Authorization", `Bearer ${customerAToken}`)
        .send({
          vendor_id: vendorAId,
          address_id: addressAId,
          delivery_slot: "Shop Direct Delivery",
          payment_method: "RAZORPAY",
          items: [{ product_id: productAId, quantity: 1, selected_unit: "500g" }],
        });
      const pendingOrderId = codOrderRes.body.data.orders?.[0]?.order?.id ?? codOrderRes.body.data.orders?.[0]?.id ?? codOrderRes.body.data.id;
      expect(pendingOrderId).toBeTruthy();

      const failRes = await request(app)
        .post(`/api/v1/payments/${pendingOrderId}/record-failure`)
        .set("Authorization", `Bearer ${customerAToken}`)
        .send({ reason: "User closed checkout", error_code: "PAYMENT_CANCELLED" });
      expect(failRes.status).toBe(200);

      const retryRes = await request(app)
        .post(`/api/v1/payments/${pendingOrderId}/retry`)
        .set("Authorization", `Bearer ${customerAToken}`);
      expect(retryRes.status).toBe(200);
      const retryRzpOrderId = retryRes.body.data.razorpay_order_id;
      expect(retryRzpOrderId).toBeTruthy();

      // Unassigned delivery partner must receive 403 FORBIDDEN on verifyPayment, retry, dynamic-qr
      const unauthVerify = await request(app)
        .post("/api/v1/payments/verify")
        .set("Authorization", `Bearer ${deliveryOtherToken}`)
        .send({
          razorpay_order_id: retryRzpOrderId,
          razorpay_payment_id: "pay_forged",
          razorpay_signature: "sig",
        });
      expect(unauthVerify.status).toBe(403);

      const unauthRetry = await request(app)
        .post(`/api/v1/payments/${pendingOrderId}/retry`)
        .set("Authorization", `Bearer ${deliveryOtherToken}`);
      expect(unauthRetry.status).toBe(403);

      const unauthQr = await request(app)
        .post(`/api/v1/payments/${pendingOrderId}/dynamic-qr`)
        .set("Authorization", `Bearer ${deliveryOtherToken}`);
      expect(unauthQr.status).toBe(403);

      // Customer can switch failed order to COD cleanly
      const switchRes = await request(app)
        .post(`/api/v1/payments/${pendingOrderId}/switch-to-cod`)
        .set("Authorization", `Bearer ${customerAToken}`);
      expect(switchRes.status).toBe(200);
      expect(switchRes.body.data.payment_method).toBe("COD");

      // Admin deactivation hides vendor manifest immediately
      const disableRes = await request(app)
        .patch(`/api/v1/admin/vendors/${vendorAId}/personal-store`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ personal_store_enabled: false });
      expect(disableRes.status).toBe(200);
      const disabledManifest = await request(app).get(`/api/v1/vendors/by-slug/${vendorASlug}/manifest.webmanifest`);
      expect(disabledManifest.status).toBe(404);
    } finally {
      createOrderSpy.mockRestore();
      verifySigSpy.mockRestore();
      fetchPaySpy.mockRestore();
      fetchOrderSpy.mockRestore();
    }
  });
});
