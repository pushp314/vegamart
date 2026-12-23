import sharp from "sharp";
import request from "supertest";
import { VendorStatus } from "@prisma/client";

jest.mock("../../src/database/prisma", () => ({
  __esModule: true,
  default: {
    vendorProfile: {
      findFirst: jest.fn(),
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

jest.mock("../../src/storage/r2.client", () => {
  const actual = jest.requireActual("../../src/storage/r2.client");
  return {
    ...actual,
    isR2Configured: jest.fn().mockReturnValue(true),
    downloadObject: jest.fn(),
  };
});

import app from "../../src/app";
import { env } from "../../src/config";
import prisma from "../../src/database/prisma";
import * as r2Client from "../../src/storage/r2.client";
import {
  clearVendorIconCache,
  deriveVendorInitials,
  isAuthorizedAssetUrl,
} from "../../src/services/vendor-icon.service";

const db = prisma as unknown as {
  vendorProfile: { findFirst: jest.Mock };
};

async function createSampleLogoPng(color: { r: number; g: number; b: number }): Promise<Buffer> {
  return sharp({
    create: {
      width: 300,
      height: 150,
      channels: 4,
      background: { ...color, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

describe("VEGAMART-013 Vendor PWA Icon Generation & Trusted Asset Security", () => {
  const originalR2PublicUrl = env.R2_PUBLIC_URL;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    clearVendorIconCache();
    (env as { R2_PUBLIC_URL: string }).R2_PUBLIC_URL = "https://cdn.vegamart.in";
    (r2Client.isR2Configured as jest.Mock).mockReturnValue(true);
    global.fetch = jest.fn() as unknown as typeof fetch;
  });

  afterAll(() => {
    (env as { R2_PUBLIC_URL: string }).R2_PUBLIC_URL = originalR2PublicUrl;
    global.fetch = originalFetch;
  });

  it("derives clean initials for placeholder store icons", () => {
    expect(deriveVendorInitials("Sharma Fresh Mart")).toBe("SF");
    expect(deriveVendorInitials("Bistro")).toBe("BI");
    expect(deriveVendorInitials("")).toBe("ST");
  });

  it("restricts remote asset fetching to authorized HTTPS storage locations", () => {
    expect(isAuthorizedAssetUrl("https://cdn.vegamart.in/vendors/logo.png")).toBe(true);
    expect(isAuthorizedAssetUrl("http://cdn.vegamart.in/vendors/logo.png")).toBe(false);
    expect(isAuthorizedAssetUrl("http://127.0.0.1:8080/secret")).toBe(false);
    expect(isAuthorizedAssetUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAuthorizedAssetUrl("https://evil.example.com/payload.png")).toBe(false);
    expect(isAuthorizedAssetUrl("not-a-url")).toBe(false);
  });

  it("generates 192x192, 512x512, and maskable PNGs from an authorized R2 logo", async () => {
    const sampleLogo = await createSampleLogoPng({ r: 220, g: 38, b: 38 });
    (r2Client.downloadObject as jest.Mock).mockResolvedValue({
      buffer: sampleLogo,
      contentType: "image/png",
    });

    db.vendorProfile.findFirst.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      slug: "spice-kitchen",
      business_name: "Spice Kitchen",
      logo_url: "https://cdn.vegamart.in/vendors/spice-logo.png",
      status: VendorStatus.APPROVED,
      personal_store_enabled: true,
    });

    const res192 = await request(app)
      .get("/api/v1/vendors/by-slug/spice-kitchen/icon?size=192&purpose=any")
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res192.status).toBe(200);
    expect(res192.headers["content-type"]).toContain("image/png");
    const meta192 = await sharp(res192.body).metadata();
    expect(meta192.format).toBe("png");
    expect(meta192.width).toBe(192);
    expect(meta192.height).toBe(192);

    const res512Mask = await request(app)
      .get("/api/v1/vendors/by-slug/spice-kitchen/icon?size=512&purpose=maskable")
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res512Mask.status).toBe(200);
    const meta512 = await sharp(res512Mask.body).metadata();
    expect(meta512.format).toBe("png");
    expect(meta512.width).toBe(512);
    expect(meta512.height).toBe(512);
  });

  it("blocks fetching untrusted external logo URLs and renders distinct vendor monogram placeholders without VegaMart branding", async () => {
    db.vendorProfile.findFirst
      .mockResolvedValueOnce({
        id: "22222222-2222-4222-8222-222222222222",
        slug: "untrusted-logo-shop",
        business_name: "Untrusted Logo Shop",
        logo_url: "https://untrusted-host.example/ssrf.png",
        status: VendorStatus.APPROVED,
        personal_store_enabled: true,
      })
      .mockResolvedValueOnce({
        id: "33333333-3333-4333-8333-333333333333",
        slug: "alpha-bakery",
        business_name: "Alpha Bakery",
        logo_url: null,
        status: VendorStatus.APPROVED,
        personal_store_enabled: true,
      });

    const resA = await request(app)
      .get("/api/v1/vendors/by-slug/untrusted-logo-shop/icon?size=192")
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(resA.status).toBe(200);
    const metaA = await sharp(resA.body).metadata();
    expect(metaA.width).toBe(192);
    expect(metaA.height).toBe(192);

    const resB = await request(app)
      .get("/api/v1/vendors/by-slug/alpha-bakery/icon?size=192")
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(resB.status).toBe(200);
    expect(Buffer.compare(resA.body, resB.body)).not.toBe(0);
  });

  it("rejects non-image R2 payloads via magic-byte validation and falls back to placeholder", async () => {
    (r2Client.downloadObject as jest.Mock).mockResolvedValue({
      buffer: Buffer.from("<svg><script>alert(1)</script></svg>"),
      contentType: "image/svg+xml",
    });

    db.vendorProfile.findFirst.mockResolvedValue({
      id: "44444444-4444-4444-8444-444444444444",
      slug: "svg-store",
      business_name: "SVG Store",
      logo_url: "https://cdn.vegamart.in/vendors/bad.svg",
      status: VendorStatus.APPROVED,
      personal_store_enabled: true,
    });

    const res = await request(app)
      .get("/api/v1/vendors/by-slug/svg-store/icon?size=512")
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    const meta = await sharp(res.body).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(512);
  });

  it("returns 404 when personal store is disabled or vendor is suspended", async () => {
    db.vendorProfile.findFirst.mockResolvedValue({
      id: "55555555-5555-4555-8555-555555555555",
      slug: "disabled-store",
      business_name: "Disabled Store",
      logo_url: null,
      status: VendorStatus.APPROVED,
      personal_store_enabled: false,
    });

    const resDisabled = await request(app).get(
      "/api/v1/vendors/by-slug/disabled-store/icon?size=192",
    );
    expect(resDisabled.status).toBe(404);

    db.vendorProfile.findFirst.mockResolvedValue({
      id: "55555555-5555-4555-8555-555555555555",
      slug: "suspended-store",
      business_name: "Suspended Store",
      logo_url: null,
      status: VendorStatus.SUSPENDED,
      personal_store_enabled: true,
    });

    const resSuspended = await request(app).get(
      "/api/v1/vendors/by-slug/suspended-store/icon?size=192",
    );
    expect(resSuspended.status).toBe(404);
  });
});
