import crypto from "node:crypto";
import request from "supertest";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { cacheService } from "../../src/database/cache";
import { ROLES } from "../../src/constants/roles";
import { signAccessToken } from "../../src/services/token.service";
import { evaluateVendorCoverage, haversineDistanceKm } from "../../src/utils/geo";

/**
 * Compute coordinates `km` due north of `(lat, lng)` using the same Earth radius (6371 km)
 * used by `haversineDistanceKm` so Haversine boundary distances are exact.
 */
function pointNorthOf(lat: number, lng: number, km: number): { lat: number; lng: number } {
  const EARTH_RADIUS_KM = 6371;
  const dLatDeg = (km / EARTH_RADIUS_KM) * (180 / Math.PI);
  return { lat: lat + dLatDeg, lng };
}

describe("VEGAMART-018 — Geographical Radius-Based Vendor Discovery & Delivery Coverage (Real Test DB)", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const SAKTI_LAT = 22.027;
  const SAKTI_LNG = 82.961;

  // Synthetic Sakti test coordinates at exact distances
  const pt1Km = pointNorthOf(SAKTI_LAT, SAKTI_LNG, 1.0);
  const pt3Km = pointNorthOf(SAKTI_LAT, SAKTI_LNG, 3.0);
  const pt4_9Km = pointNorthOf(SAKTI_LAT, SAKTI_LNG, 4.9);
  const pt5_0Km = pointNorthOf(SAKTI_LAT, SAKTI_LNG, 5.0);
  const pt5_1Km = pointNorthOf(SAKTI_LAT, SAKTI_LNG, 5.1);
  const pt6_0Km = pointNorthOf(SAKTI_LAT, SAKTI_LNG, 6.0);
  const pt12_0Km = pointNorthOf(SAKTI_LAT, SAKTI_LNG, 12.0);

  const vendorUserId = crypto.randomUUID();
  const roamingUserId = crypto.randomUUID();
  const otherVendorUserId = crypto.randomUUID();
  const noCoordsUserId = crypto.randomUUID();
  const customerUserId = crypto.randomUUID();

  const vendorSessionId = crypto.randomUUID();
  const otherVendorSessionId = crypto.randomUUID();
  const customerSessionId = crypto.randomUUID();

  const categoryId = crypto.randomUUID();
  const saktiVendorId = crypto.randomUUID();
  const roamingVendorId = crypto.randomUUID();
  const otherVendorId = crypto.randomUUID();
  const noCoordsVendorId = crypto.randomUUID();
  const saktiProductId = crypto.randomUUID();
  const saktiSecondProductId = crypto.randomUUID();
  const roamingProductId = crypto.randomUUID();

  const addr3KmVillageId = crypto.randomUUID();
  const addr5_0KmId = crypto.randomUUID();
  const addr5_1KmSameCityId = crypto.randomUUID();
  const addrMissingCoordsId = crypto.randomUUID();

  let vendorToken = "";
  let otherVendorToken = "";
  let customerToken = "";

  beforeAll(async () => {
    const vendorRole =
      (await prisma.role.findFirst({ where: { slug: ROLES.VENDOR } })) ??
      (await prisma.role.create({ data: { name: "Vendor", slug: ROLES.VENDOR } }));
    const customerRole =
      (await prisma.role.findFirst({ where: { slug: ROLES.CUSTOMER } })) ??
      (await prisma.role.create({ data: { name: "Customer", slug: ROLES.CUSTOMER } }));

    await prisma.user.createMany({
      data: [
        {
          id: vendorUserId,
          role_id: vendorRole.id,
          name: `Sakti Vendor ${runId}`,
          email: `g018_v_${runId}@test.local`,
          phone: `91${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: roamingUserId,
          role_id: vendorRole.id,
          name: `Roaming Vendor ${runId}`,
          email: `g018_r_${runId}@test.local`,
          phone: `92${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: otherVendorUserId,
          role_id: vendorRole.id,
          name: `Other Vendor ${runId}`,
          email: `g018_o_${runId}@test.local`,
          phone: `93${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: noCoordsUserId,
          role_id: vendorRole.id,
          name: `NoCoords Vendor ${runId}`,
          email: `g018_nc_${runId}@test.local`,
          phone: `94${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: customerUserId,
          role_id: customerRole.id,
          name: `Geo Customer ${runId}`,
          email: `g018_c_${runId}@test.local`,
          phone: `95${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
      ],
    });

    await prisma.session.createMany({
      data: [
        {
          id: vendorSessionId,
          user_id: vendorUserId,
          is_active: true,
          expires_at: new Date(Date.now() + 86_400_000),
        },
        {
          id: otherVendorSessionId,
          user_id: otherVendorUserId,
          is_active: true,
          expires_at: new Date(Date.now() + 86_400_000),
        },
        {
          id: customerSessionId,
          user_id: customerUserId,
          is_active: true,
          expires_at: new Date(Date.now() + 86_400_000),
        },
      ],
    });

    vendorToken = signAccessToken({
      sub: vendorUserId,
      email: `g018_v_${runId}@test.local`,
      role: ROLES.VENDOR,
      session_id: vendorSessionId,
    });
    otherVendorToken = signAccessToken({
      sub: otherVendorUserId,
      email: `g018_o_${runId}@test.local`,
      role: ROLES.VENDOR,
      session_id: otherVendorSessionId,
    });
    customerToken = signAccessToken({
      sub: customerUserId,
      email: `g018_c_${runId}@test.local`,
      role: ROLES.CUSTOMER,
      session_id: customerSessionId,
    });

    await prisma.category.create({
      data: {
        id: categoryId,
        name: `Geo Fresh ${runId}`,
        slug: `geo-fresh-${runId}`,
        image_url: "https://cdn.example.com/fresh.jpg",
        is_active: true,
      },
    });

    await prisma.vendorProfile.createMany({
      data: [
        {
          id: saktiVendorId,
          user_id: vendorUserId,
          business_name: `Sakti Kirana ${runId}`,
          slug: `sakti-kirana-${runId}`,
          category_id: categoryId,
          category: `Geo Fresh ${runId}`,
          address: "Main Road, Sakti",
          city: "Sakti",
          state: "Chhattisgarh",
          pincode: "495689",
          latitude: SAKTI_LAT,
          longitude: SAKTI_LNG,
          delivery_radius_km: 5,
          is_open: true,
          status: "APPROVED",
          provides_delivery: true,
          delivery_fee: 20,
          delivery_configs: {
            shop_delivery: {
              enabled: true,
              delivery_fee: 20,
              min_order: 0,
              online_payment_enabled: true,
              cod_enabled: true,
              full_payment_enabled: true,
              advance_payment_enabled: false,
            },
            self_pickup: {
              enabled: true,
              advance_percentage: 0,
              min_order: 0,
              online_payment_enabled: true,
              cod_enabled: true,
              full_payment_enabled: true,
              advance_payment_enabled: false,
            },
          },
        },
        {
          id: roamingVendorId,
          user_id: roamingUserId,
          business_name: `Sakti Cart ${runId}`,
          slug: `sakti-cart-${runId}`,
          category_id: categoryId,
          category: `Geo Fresh ${runId}`,
          address: "Outer Sakti",
          city: "Sakti",
          state: "Chhattisgarh",
          pincode: "495689",
          // Home profile coords are 12 km away; daily broadcast will move inside 5 km
          latitude: pt12_0Km.lat,
          longitude: pt12_0Km.lng,
          delivery_radius_km: 5,
          roaming: true,
          is_open: true,
          status: "APPROVED",
          provides_delivery: true,
        },
        {
          id: otherVendorId,
          user_id: otherVendorUserId,
          business_name: `Champa Distant ${runId}`,
          slug: `champa-distant-${runId}`,
          category_id: categoryId,
          category: `Geo Fresh ${runId}`,
          address: "Station Road, Champa",
          city: "Champa",
          state: "Chhattisgarh",
          pincode: "495671",
          latitude: pt12_0Km.lat,
          longitude: pt12_0Km.lng,
          delivery_radius_km: 5,
          is_open: true,
          status: "APPROVED",
        },
        {
          id: noCoordsVendorId,
          user_id: noCoordsUserId,
          business_name: `NoCoords Shop ${runId}`,
          slug: `nocoords-shop-${runId}`,
          category_id: categoryId,
          category: `Geo Fresh ${runId}`,
          address: "Unknown Lane",
          city: "Sakti",
          state: "Chhattisgarh",
          pincode: "495689",
          latitude: null,
          longitude: null,
          delivery_radius_km: 5,
          is_open: true,
          status: "APPROVED",
        },
      ],
    });

    await prisma.product.createMany({
      data: [
        {
          id: saktiProductId,
          vendor_id: saktiVendorId,
          category_id: categoryId,
          name: `Sakti Onion ${runId}`,
          slug: `sakti-onion-${runId}`,
          price: 40,
          mrp: 50,
          unit: "1 kg",
          stock: 25,
          total_stock: 25,
          is_active: true,
          is_available: true,
        },
        {
          id: saktiSecondProductId,
          vendor_id: saktiVendorId,
          category_id: categoryId,
          name: `Sakti Tomato ${runId}`,
          slug: `sakti-tomato-${runId}`,
          price: 30,
          mrp: 40,
          unit: "1 kg",
          stock: 25,
          total_stock: 25,
          is_active: true,
          is_available: true,
        },
        {
          id: roamingProductId,
          vendor_id: roamingVendorId,
          category_id: categoryId,
          name: `Cart Guava ${runId}`,
          slug: `cart-guava-${runId}`,
          price: 60,
          mrp: 70,
          unit: "1 kg",
          stock: 15,
          total_stock: 15,
          is_active: true,
          is_available: true,
        },
      ],
    });

    await prisma.address.createMany({
      data: [
        {
          id: addr3KmVillageId,
          user_id: customerUserId,
          label: "Village Home",
          full_address: "Baradwar Road Village",
          city: "Baradwar",
          state: "Chhattisgarh",
          pincode: "495687",
          latitude: pt3Km.lat,
          longitude: pt3Km.lng,
          is_default: true,
        },
        {
          id: addr5_0KmId,
          user_id: customerUserId,
          label: "Exact 5km Edge",
          full_address: "Boundary Plot",
          city: "Champa Nagar",
          state: "Chhattisgarh",
          pincode: "495671",
          latitude: pt5_0Km.lat,
          longitude: pt5_0Km.lng,
        },
        {
          id: addr5_1KmSameCityId,
          user_id: customerUserId,
          label: "Outside Same City",
          full_address: "Outer Sakti Colony",
          city: "Sakti",
          state: "Chhattisgarh",
          pincode: "495689",
          latitude: pt5_1Km.lat,
          longitude: pt5_1Km.lng,
        },
        {
          id: addrMissingCoordsId,
          user_id: customerUserId,
          label: "No Pin",
          full_address: "Unpinned House",
          city: "Sakti",
          state: "Chhattisgarh",
          pincode: "495689",
          latitude: null,
          longitude: null,
        },
      ],
    });

    await cacheService.invalidateNamespace("vendor");
    await cacheService.invalidateNamespace("product");
    await cacheService.invalidateNamespace("search");
  });

  afterAll(async () => {
    await prisma.cartItem.deleteMany({ where: { cart: { user_id: customerUserId } } }).catch(() => {});
    await prisma.cart.deleteMany({ where: { user_id: customerUserId } }).catch(() => {});
    await prisma.vendorDailyLocation.deleteMany({ where: { vendor_id: roamingVendorId } }).catch(() => {});
    await prisma.product.deleteMany({ where: { id: { in: [saktiProductId, saktiSecondProductId, roamingProductId] } } }).catch(() => {});
    await prisma.address.deleteMany({ where: { user_id: customerUserId } }).catch(() => {});
    await prisma.vendorProfile.deleteMany({ where: { id: { in: [saktiVendorId, roamingVendorId, otherVendorId, noCoordsVendorId] } } }).catch(() => {});
    await prisma.category.deleteMany({ where: { id: categoryId } }).catch(() => {});
    await prisma.session.deleteMany({ where: { user_id: { in: [vendorUserId, otherVendorUserId, customerUserId] } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [vendorUserId, roamingUserId, otherVendorUserId, noCoordsUserId, customerUserId] } } }).catch(() => {});
  });

  it("1. unit engine accuracy: Sakti boundaries 1, 3, 4.9, 5.0 covered and 5.1, 6.0 excluded regardless of city", () => {
    expect(haversineDistanceKm(SAKTI_LAT, SAKTI_LNG, pt1Km.lat, pt1Km.lng)).toBeCloseTo(1.0, 4);
    expect(haversineDistanceKm(SAKTI_LAT, SAKTI_LNG, pt5_0Km.lat, pt5_0Km.lng)).toBeCloseTo(5.0, 4);
    expect(haversineDistanceKm(SAKTI_LAT, SAKTI_LNG, pt5_1Km.lat, pt5_1Km.lng)).toBeCloseTo(5.1, 4);

    // 1 km same city
    expect(
      evaluateVendorCoverage({
        customerLat: pt1Km.lat,
        customerLng: pt1Km.lng,
        customerCity: "Sakti",
        vendorLat: SAKTI_LAT,
        vendorLng: SAKTI_LNG,
        vendorCity: "Sakti",
        deliveryRadiusKm: 5,
      }).isCovered
    ).toBe(true);

    // 3 km another village
    const res3 = evaluateVendorCoverage({
      customerLat: pt3Km.lat,
      customerLng: pt3Km.lng,
      customerCity: "Village Baradwar",
      vendorLat: SAKTI_LAT,
      vendorLng: SAKTI_LNG,
      vendorCity: "Sakti",
      deliveryRadiusKm: 5,
    });
    expect(res3.isCovered).toBe(true);
    expect(res3.reason).toBe("WITHIN_RADIUS");

    // 4.9 km different pincode / different city spelling
    expect(
      evaluateVendorCoverage({
        customerLat: pt4_9Km.lat,
        customerLng: pt4_9Km.lng,
        customerCity: "Sakti Nagar Tahsil",
        vendorLat: SAKTI_LAT,
        vendorLng: SAKTI_LNG,
        vendorCity: "Sakti",
        deliveryRadiusKm: 5,
      }).isCovered
    ).toBe(true);

    // Exactly 5.0 km covered
    expect(
      evaluateVendorCoverage({
        customerLat: pt5_0Km.lat,
        customerLng: pt5_0Km.lng,
        customerCity: "Champa",
        vendorLat: SAKTI_LAT,
        vendorLng: SAKTI_LNG,
        vendorCity: "Sakti",
        deliveryRadiusKm: 5,
      }).isCovered
    ).toBe(true);

    // 5.1 km in SAME city -> outside coverage
    const res5_1 = evaluateVendorCoverage({
      customerLat: pt5_1Km.lat,
      customerLng: pt5_1Km.lng,
      customerCity: "Sakti",
      vendorLat: SAKTI_LAT,
      vendorLng: SAKTI_LNG,
      vendorCity: "Sakti",
      deliveryRadiusKm: 5,
    });
    expect(res5_1.isCovered).toBe(false);
    expect(res5_1.reason).toBe("OUT_OF_RADIUS");

    // 6.0 km in another town -> outside coverage
    expect(
      evaluateVendorCoverage({
        customerLat: pt6_0Km.lat,
        customerLng: pt6_0Km.lng,
        customerCity: "Champa",
        vendorLat: SAKTI_LAT,
        vendorLng: SAKTI_LNG,
        vendorCity: "Sakti",
        deliveryRadiusKm: 5,
      }).isCovered
    ).toBe(false);
  });

  it("2. vendor & product discovery includes 1km, 3km (other village), 4.9km, and exact 5.0km even when city differs, and excludes 5.1km/6km", async () => {
    for (const pt of [
      { label: "1km", ...pt1Km, city: "Sakti" },
      { label: "3km-other-village", ...pt3Km, city: "Baradwar" },
      { label: "4.9km-other-pincode", ...pt4_9Km, city: "Champa" },
      { label: "5.0km-edge", ...pt5_0Km, city: "Sakti Nagar" },
    ]) {
      const startMs = Date.now();
      const vRes = await request(app).get(
        `/api/v1/vendors?lat=${pt.lat}&lng=${pt.lng}&city=${encodeURIComponent(pt.city)}&per_page=100`
      );
      const elapsed = Date.now() - startMs;
      expect(vRes.status).toBe(200);
      expect(elapsed).toBeLessThan(1500);
      const vendorIds = (vRes.body.data as any[]).map((v) => v.id);
      expect(vendorIds).toContain(saktiVendorId);
      expect(vendorIds).not.toContain(noCoordsVendorId);

      const nRes = await request(app).get(
        `/api/v1/vendors/nearby?lat=${pt.lat}&lng=${pt.lng}&city=${encodeURIComponent(pt.city)}&per_page=100`
      );
      expect(nRes.status).toBe(200);
      const nearbyIds = (nRes.body.data as any[]).map((entry) => entry.vendor?.id);
      expect(nearbyIds).toContain(saktiVendorId);

      const pRes = await request(app).get(
        `/api/v1/products?lat=${pt.lat}&lng=${pt.lng}&city=${encodeURIComponent(pt.city)}&per_page=100`
      );
      expect(pRes.status).toBe(200);
      const productIds = (pRes.body.data as any[]).map((p) => p.id);
      expect(productIds).toContain(saktiProductId);

      const sRes = await request(app).get(
        `/api/v1/search?q=${encodeURIComponent(runId)}&lat=${pt.lat}&lng=${pt.lng}&city=${encodeURIComponent(pt.city)}`
      );
      expect(sRes.status).toBe(200);
      expect((sRes.body.data.vendors as any[]).map((v) => v.id)).toContain(saktiVendorId);
      expect((sRes.body.data.products as any[]).map((p) => p.id)).toContain(saktiProductId);
    }

    for (const outPt of [
      { label: "5.1km-same-city", ...pt5_1Km, city: "Sakti" },
      { label: "6.0km-other-town", ...pt6_0Km, city: "Champa" },
    ]) {
      const vRes = await request(app).get(
        `/api/v1/vendors?lat=${outPt.lat}&lng=${outPt.lng}&city=${encodeURIComponent(outPt.city)}&per_page=100`
      );
      expect(vRes.status).toBe(200);
      expect((vRes.body.data as any[]).map((v) => v.id)).not.toContain(saktiVendorId);

      const nRes = await request(app).get(
        `/api/v1/vendors/nearby?lat=${outPt.lat}&lng=${outPt.lng}&per_page=100`
      );
      expect(nRes.status).toBe(200);
      expect((nRes.body.data as any[]).map((entry) => entry.vendor?.id)).not.toContain(saktiVendorId);

      const pRes = await request(app).get(
        `/api/v1/products?lat=${outPt.lat}&lng=${outPt.lng}&city=${encodeURIComponent(outPt.city)}&per_page=100`
      );
      expect(pRes.status).toBe(200);
      expect((pRes.body.data as any[]).map((p) => p.id)).not.toContain(saktiProductId);
    }

    // Direct vendor storefront remains viewable even when browsing from outside radius
    const directRes = await request(app).get(
      `/api/v1/products?vendor_id=${saktiVendorId}&lat=${pt6_0Km.lat}&lng=${pt6_0Km.lng}`
    );
    expect(directRes.status).toBe(200);
    expect((directRes.body.data as any[]).map((p) => p.id)).toContain(saktiProductId);
  });

  it("3. checkout preview allows 3km other village & 5.0km edge, blocks 5.1km same city and missing coords safely", async () => {
    await request(app)
      .post("/api/v1/cart/items")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ product_id: saktiProductId, quantity: 2 })
      .expect(200);

    // 3 km other village ("Baradwar") passes home delivery checkout!
    const okVillage = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ address_id: addr3KmVillageId, delivery_slot: "Shop Delivery" });
    expect(okVillage.status).toBe(200);

    // 5.0 km boundary passes
    const okBoundary = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ address_id: addr5_0KmId, delivery_slot: "Shop Delivery" });
    expect(okBoundary.status).toBe(200);

    // 5.1 km in SAME city rejected with OUT_OF_DELIVERY_RADIUS
    const outRes = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ address_id: addr5_1KmSameCityId, delivery_slot: "Shop Delivery" });
    expect(outRes.status).toBe(400);
    expect(outRes.body.error.code).toBe("OUT_OF_DELIVERY_RADIUS");

    // 5.1 km Self Pickup still allowed!
    const pickupRes = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ address_id: addr5_1KmSameCityId, delivery_slot: "Self Pickup" });
    expect(pickupRes.status).toBe(200);

    // Missing customer coordinates prompts ADDRESS_COORDINATES_REQUIRED safely
    const missingPinRes = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ address_id: addrMissingCoordsId, delivery_slot: "Shop Delivery" });
    expect(missingPinRes.status).toBe(400);
    expect(missingPinRes.body.error.code).toBe("ADDRESS_COORDINATES_REQUIRED");
  });

  it("4. dynamic radius 5km -> 10km -> 5km updates discovery, DB persistence, and checkout eligibility, while rejecting unauthorized updates", async () => {
    // Unauthorized: unauthenticated -> 401
    const unauthRes = await request(app)
      .patch("/api/v1/vendors/location")
      .send({ delivery_radius_km: 15 });
    expect(unauthRes.status).toBe(401);

    // Customer cannot update vendor location -> 403 or 404 (no vendor ownership)
    const custForbidden = await request(app)
      .patch("/api/v1/vendors/location")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ delivery_radius_km: 15 });
    expect([403, 404]).toContain(custForbidden.status);

    // Expand Sakti vendor radius from 5 km to 10 km
    const expandRes = await request(app)
      .patch("/api/v1/vendors/location")
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({ delivery_radius_km: 10 });
    expect(expandRes.status).toBe(200);
    expect(Number(expandRes.body.data.delivery_radius_km)).toBe(10);

    // Other vendor updating their OWN location must NOT touch Sakti vendor's radius
    await request(app)
      .patch("/api/v1/vendors/location")
      .set("Authorization", `Bearer ${otherVendorToken}`)
      .send({ delivery_radius_km: 2 })
      .expect(200);
    const saktiAfterOther = await prisma.vendorProfile.findUnique({ where: { id: saktiVendorId } });
    expect(saktiAfterOther?.delivery_radius_km).toBe(10);

    // 5.1 km and 6.0 km customers can now discover Sakti vendor & pass 5.1 km checkout
    const v6Res = await request(app).get(
      `/api/v1/vendors?lat=${pt6_0Km.lat}&lng=${pt6_0Km.lng}&per_page=100`
    );
    expect(v6Res.status).toBe(200);
    expect((v6Res.body.data as any[]).map((v) => v.id)).toContain(saktiVendorId);

    const ok5_1Checkout = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ address_id: addr5_1KmSameCityId, delivery_slot: "Shop Delivery" });
    expect(ok5_1Checkout.status).toBe(200);

    // Shrink radius back 10 km -> 5 km
    const shrinkRes = await request(app)
      .patch("/api/v1/vendors/location")
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({ delivery_radius_km: 5 });
    expect(shrinkRes.status).toBe(200);

    const v6AfterShrink = await request(app).get(
      `/api/v1/vendors?lat=${pt6_0Km.lat}&lng=${pt6_0Km.lng}&per_page=100`
    );
    expect((v6AfterShrink.body.data as any[]).map((v) => v.id)).not.toContain(saktiVendorId);

    const blocked5_1Checkout = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ address_id: addr5_1KmSameCityId, delivery_slot: "Shop Delivery" });
    expect(blocked5_1Checkout.status).toBe(400);
    expect(blocked5_1Checkout.body.error.code).toBe("OUT_OF_DELIVERY_RADIUS");

    // Vendor shifts coordinates to 1km North -> now the 5.1km point is only 4.1km away (inside 5km!)
    await request(app)
      .patch("/api/v1/vendors/location")
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({ latitude: pt1Km.lat, longitude: pt1Km.lng })
      .expect(200);

    const movedDiscoverRes = await request(app).get(
      `/api/v1/vendors?lat=${pt5_1Km.lat}&lng=${pt5_1Km.lng}&per_page=100`
    );
    expect((movedDiscoverRes.body.data as any[]).map((v) => v.id)).toContain(saktiVendorId);

    const movedCheckoutRes = await request(app)
      .post("/api/v1/checkout/preview")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ address_id: addr5_1KmSameCityId, delivery_slot: "Shop Delivery" });
    expect(movedCheckoutRes.status).toBe(200);

    // Restore original Sakti vendor coordinates for Test 5
    await request(app)
      .patch("/api/v1/vendors/location")
      .set("Authorization", `Bearer ${vendorToken}`)
      .send({ latitude: SAKTI_LAT, longitude: SAKTI_LNG })
      .expect(200);
  });

  it("5. roaming vendor live location freshness & nearby-places preview endpoint work cleanly", async () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Roaming vendor's profile is 12km away, so before broadcasting today's live location it's excluded from Sakti center
    const beforeBroadcast = await request(app).get(
      `/api/v1/vendors?lat=${SAKTI_LAT}&lng=${SAKTI_LNG}&per_page=100`
    );
    expect((beforeBroadcast.body.data as any[]).map((v) => v.id)).not.toContain(roamingVendorId);

    // Fresh broadcast moves roaming cart to 1 km north of Sakti center
    const livePt = pointNorthOf(SAKTI_LAT, SAKTI_LNG, 1.0);
    await prisma.vendorDailyLocation.upsert({
      where: {
        vendor_id_broadcast_date: {
          vendor_id: roamingVendorId,
          broadcast_date: today,
        },
      },
      create: {
        vendor_id: roamingVendorId,
        broadcast_date: today,
        area: "Sakti Chowk",
        address: "Near Station",
        latitude: livePt.lat,
        longitude: livePt.lng,
        is_active: true,
      },
      update: {
        latitude: livePt.lat,
        longitude: livePt.lng,
        is_active: true,
        updated_at: new Date(),
      },
    });
    await cacheService.invalidateNamespace("vendor");

    const afterLive = await request(app).get(
      `/api/v1/vendors?lat=${SAKTI_LAT}&lng=${SAKTI_LNG}&per_page=100`
    );
    expect((afterLive.body.data as any[]).map((v) => v.id)).toContain(roamingVendorId);

    // Expire freshness (> 24h old updated_at) -> falls back to profile coords (12 km)
    await prisma.vendorDailyLocation.update({
      where: {
        vendor_id_broadcast_date: {
          vendor_id: roamingVendorId,
          broadcast_date: today,
        },
      },
      data: {
        updated_at: new Date(Date.now() - 26 * 60 * 60 * 1000),
      },
    });
    await cacheService.invalidateNamespace("vendor");

    const afterStale = await request(app).get(
      `/api/v1/vendors?lat=${SAKTI_LAT}&lng=${SAKTI_LNG}&per_page=100`
    );
    expect((afterStale.body.data as any[]).map((v) => v.id)).not.toContain(roamingVendorId);

    // Pagination total accuracy test: Sakti vendor has 2 products, Champa vendor has 0 (and is 12km away)
    const page1 = await request(app).get(
      `/api/v1/products?lat=${SAKTI_LAT}&lng=${SAKTI_LNG}&vendor_category_id=${categoryId}&per_page=1&page=1`
    );
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(1);
    expect(page1.body.pagination.total).toBe(2);
    expect(page1.body.pagination.total_pages).toBe(2);

    // Nearby places informational endpoint works safely
    const previewRes = await request(app).get(
      `/api/v1/locations/nearby-places?lat=${SAKTI_LAT}&lng=${SAKTI_LNG}&radius_km=5`
    );
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.informational_only).toBe(true);
    expect(Array.isArray(previewRes.body.data.places)).toBe(true);
  });
});
