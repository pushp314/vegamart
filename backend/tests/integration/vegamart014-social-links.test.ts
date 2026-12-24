import crypto from "node:crypto";
import request from "supertest";

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import { ROLES } from "../../src/constants/roles";
import { signAccessToken } from "../../src/services/token.service";
import { SOCIAL_PLATFORMS } from "../../src/validators/vendor-social-link.validators";

describe("VEGAMART-014 — Vendor Social Media Management (Real Test DB)", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const vendorAUserId = crypto.randomUUID();
  const vendorBUserId = crypto.randomUUID();
  const customerUserId = crypto.randomUUID();
  const sessionAId = crypto.randomUUID();
  const sessionBId = crypto.randomUUID();
  const sessionCustId = crypto.randomUUID();
  const vendorAId = crypto.randomUUID();
  const vendorBId = crypto.randomUUID();

  let tokenA = "";
  let tokenB = "";
  let customerToken = "";

  const createdLinkIds: string[] = [];

  beforeAll(async () => {
    const vendorRole =
      (await prisma.role.findFirst({ where: { slug: "vendor" } })) ??
      (await prisma.role.create({ data: { name: "Vendor", slug: "vendor" } }));
    const customerRole =
      (await prisma.role.findFirst({ where: { slug: "customer" } })) ??
      (await prisma.role.create({ data: { name: "Customer", slug: "customer" } }));

    await prisma.user.createMany({
      data: [
        {
          id: vendorAUserId,
          role_id: vendorRole.id,
          name: `Social Vendor A ${runId}`,
          email: `s014a_${runId}@test.local`,
          phone: `93${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: vendorBUserId,
          role_id: vendorRole.id,
          name: `Social Vendor B ${runId}`,
          email: `s014b_${runId}@test.local`,
          phone: `94${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
        {
          id: customerUserId,
          role_id: customerRole.id,
          name: `Social Customer ${runId}`,
          email: `s014c_${runId}@test.local`,
          phone: `95${Math.floor(10000000 + Math.random() * 89999999)}`,
          password_hash: "hashed",
          is_verified: true,
        },
      ],
    });

    await prisma.session.createMany({
      data: [
        { id: sessionAId, user_id: vendorAUserId, is_active: true, expires_at: new Date(Date.now() + 3600_000) },
        { id: sessionBId, user_id: vendorBUserId, is_active: true, expires_at: new Date(Date.now() + 3600_000) },
        { id: sessionCustId, user_id: customerUserId, is_active: true, expires_at: new Date(Date.now() + 3600_000) },
      ],
    });

    await prisma.vendorProfile.createMany({
      data: [
        {
          id: vendorAId,
          user_id: vendorAUserId,
          business_name: `Social Bistro ${runId}`,
          slug: `social-bistro-${runId}`,
          address: "100 Main St",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          status: "APPROVED",
          is_verified: true,
          is_open: true,
        },
        {
          id: vendorBId,
          user_id: vendorBUserId,
          business_name: `Social Rival ${runId}`,
          slug: `social-rival-${runId}`,
          address: "200 Main St",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          status: "APPROVED",
          is_verified: true,
          is_open: true,
        },
      ],
    });

    tokenA = signAccessToken({
      sub: vendorAUserId,
      email: `s014a_${runId}@test.local`,
      role: ROLES.VENDOR,
      session_id: sessionAId,
    });
    tokenB = signAccessToken({
      sub: vendorBUserId,
      email: `s014b_${runId}@test.local`,
      role: ROLES.VENDOR,
      session_id: sessionBId,
    });
    customerToken = signAccessToken({
      sub: customerUserId,
      email: `s014c_${runId}@test.local`,
      role: ROLES.CUSTOMER,
      session_id: sessionCustId,
    });
  });

  afterAll(async () => {
    await prisma.vendorSocialLink
      .deleteMany({ where: { vendor_id: { in: [vendorAId, vendorBId] } } })
      .catch(() => {});
    await prisma.vendorProfile
      .deleteMany({ where: { id: { in: [vendorAId, vendorBId] } } })
      .catch(() => {});
    await prisma.session
      .deleteMany({ where: { id: { in: [sessionAId, sessionBId, sessionCustId] } } })
      .catch(() => {});
    await prisma.user
      .deleteMany({ where: { id: { in: [vendorAUserId, vendorBUserId, customerUserId] } } })
      .catch(() => {});
    await prisma.$disconnect();
  });

  it("enforces authentication and vendor role on management endpoints", async () => {
    const unauth = await request(app).get("/api/v1/vendors/me/social-links");
    expect(unauth.status).toBe(401);

    const cust = await request(app)
      .post("/api/v1/vendors/me/social-links")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ platform: "instagram", url: "https://instagram.com/test" });
    expect(cust.status).toBe(403);
  });

  it("rejects javascript:, data:, vbscript:, control-char, and unsupported platform URLs", async () => {
    const unsafeInputs = [
      { platform: "website", url: "javascript:alert(1)" },
      { platform: "custom", url: "data:text/html,<script>alert(1)</script>" },
      { platform: "instagram", url: "vbscript:msgbox(1)" },
      { platform: "website", url: "java\tscript:alert(1)" },
      { platform: "email", url: "not-an-email" },
      { platform: "email", url: "https://evil.com" },
      { platform: "unknown_platform", url: "https://example.com" },
    ];

    for (const payload of unsafeInputs) {
      const res = await request(app)
        .post("/api/v1/vendors/me/social-links")
        .set("Authorization", `Bearer ${tokenA}`)
        .send(payload);
      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
    }
  });

  it("supports creating multiple links across all 10 supported platforms without arbitrary limits", async () => {
    const sampleUrls: Record<(typeof SOCIAL_PLATFORMS)[number], string> = {
      instagram: "https://instagram.com/socialbistro",
      facebook: "https://facebook.com/socialbistro",
      whatsapp: "https://wa.me/919876543210",
      youtube: "https://youtube.com/@socialbistro",
      telegram: "https://t.me/socialbistro",
      x: "https://x.com/socialbistro",
      linkedin: "https://linkedin.com/company/socialbistro",
      website: "https://socialbistro.example.com",
      email: "orders@socialbistro.example.com",
      custom: "https://menu.socialbistro.example.com",
    };

    for (const p of SOCIAL_PLATFORMS) {
      const res = await request(app)
        .post("/api/v1/vendors/me/social-links")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({
          platform: p,
          label: `Link ${p}`,
          url: sampleUrls[p],
          is_active: true,
        });
      expect(res.status).toBe(201);
      expect(res.body.data.platform).toBe(p);
      if (p === "email") {
        expect(res.body.data.url).toBe("mailto:orders@socialbistro.example.com");
      }
      createdLinkIds.push(res.body.data.id);
    }

    // Add extra links for the same platform with a custom icon to verify no arbitrary cap & icon support
    const extra1 = await request(app)
      .post("/api/v1/vendors/me/social-links")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        platform: "custom",
        label: "Shop Location",
        url: "https://maps.google.com/?q=22.0,82.9",
        icon: "map-pin",
      });
    expect(extra1.status).toBe(201);
    expect(extra1.body.data.icon).toBe("map-pin");
    createdLinkIds.push(extra1.body.data.id);

    // Omitting icon maintains backward compatibility (icon: null)
    expect(createdLinkIds.length).toBe(11);

    const invalidIconRes = await request(app)
      .post("/api/v1/vendors/me/social-links")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        platform: "custom",
        label: "Bad Icon",
        url: "https://example.com",
        icon: "not-a-valid-icon",
      });
    expect(invalidIconRes.status).toBe(422);

    const mine = await request(app)
      .get("/api/v1/vendors/me/social-links")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(mine.status).toBe(200);
    expect(mine.body.data.length).toBe(11);
    expect(mine.body.data[0].icon).toBeNull();
    expect(mine.body.data[10].icon).toBe("map-pin");
  });

  it("supports editing, changing icon, toggling visibility, reordering, and filters disabled links from public API", async () => {
    const firstId = createdLinkIds[0]!;
    const secondId = createdLinkIds[1]!;

    // Update label + icon + hide first link
    const updateRes = await request(app)
      .patch(`/api/v1/vendors/me/social-links/${firstId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        label: "Updated IG",
        url: "https://instagram.com/updated_socialbistro",
        icon: "sparkles",
        is_active: false,
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.label).toBe("Updated IG");
    expect(updateRes.body.data.icon).toBe("sparkles");
    expect(updateRes.body.data.is_active).toBe(false);

    // Reorder: move last link (custom icon map-pin) to index 0, second link to index 1
    const lastId = createdLinkIds[createdLinkIds.length - 1]!;
    const reorderRes = await request(app)
      .patch("/api/v1/vendors/me/social-links/reorder")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ link_ids: [lastId, secondId] });
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data[0].id).toBe(lastId);
    expect(reorderRes.body.data[0].icon).toBe("map-pin");
    expect(reorderRes.body.data[1].id).toBe(secondId);

    // Public read returns ONLY active links in sort_order ASC (firstId is excluded because is_active=false)
    const pubRes = await request(app).get(`/api/v1/vendors/${vendorAId}/social-links`);
    expect(pubRes.status).toBe(200);
    const pubLinks = pubRes.body.data as Array<{ id: string; icon: string | null }>;
    const ids = pubLinks.map((l) => l.id);
    expect(ids).not.toContain(firstId);
    expect(ids[0]).toBe(lastId);
    expect(pubLinks[0]!.icon).toBe("map-pin");
    expect(ids[1]).toBe(secondId);
  });

  it("enforces vendor ownership on update, reorder, and delete (cross-vendor 403)", async () => {
    const targetId = createdLinkIds[0]!;

    const patchCross = await request(app)
      .patch(`/api/v1/vendors/me/social-links/${targetId}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ label: "Hijacked" });
    expect(patchCross.status).toBe(403);

    const reorderCross = await request(app)
      .patch("/api/v1/vendors/me/social-links/reorder")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ link_ids: [targetId] });
    expect(reorderCross.status).toBe(403);

    const delCross = await request(app)
      .delete(`/api/v1/vendors/me/social-links/${targetId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(delCross.status).toBe(403);
  });

  it("deletes own link cleanly and returns 404 on public social links for suspended vendor", async () => {
    const targetId = createdLinkIds[0]!;
    const delRes = await request(app)
      .delete(`/api/v1/vendors/me/social-links/${targetId}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(delRes.status).toBe(204);

    await prisma.vendorProfile.update({
      where: { id: vendorBId },
      data: { status: "SUSPENDED" },
    });
    const pubSuspended = await request(app).get(`/api/v1/vendors/${vendorBId}/social-links`);
    expect(pubSuspended.status).toBe(404);
  });
});
