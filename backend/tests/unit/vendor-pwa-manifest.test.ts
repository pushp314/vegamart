import { VendorStatus } from "@prisma/client";
import request from "supertest";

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

import app from "../../src/app";
import prisma from "../../src/database/prisma";
import {
  buildVendorManifest,
  deriveShortStoreName,
  inferImageMimeType,
} from "../../src/utils/vendor-manifest";

const db = prisma as unknown as {
  vendorProfile: { findFirst: jest.Mock };
};

describe("VEGAMART-008 Dynamic vendor-branded PWA manifests", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("derives clean short_name and infers logo MIME types safely", () => {
    expect(deriveShortStoreName("Chai Spot")).toBe("Chai Spot");
    expect(deriveShortStoreName("Sharma Fresh Vegetables Mart")).toBe("Sharma");
    expect(inferImageMimeType("https://cdn.example.com/logos/shop.webp?v=2")).toBe("image/webp");
    expect(inferImageMimeType("https://cdn.example.com/logos/shop.jpg")).toBe("image/jpeg");
    expect(inferImageMimeType("https://cdn.example.com/logos/shop.png")).toBe("image/png");
    expect(inferImageMimeType(null)).toBeUndefined();
  });

  it("generates distinct manifest identities, scopes, and logos for two enabled vendors", () => {
    const manifestA = buildVendorManifest({
      id: "11111111-1111-4111-8111-111111111111",
      slug: "sharma-fresh-mart",
      business_name: "Sharma Fresh Mart",
      description: "Daily organic produce",
      logo_url: "https://cdn.example.com/logos/sharma.webp",
      status: VendorStatus.APPROVED,
      personal_store_enabled: true,
    });

    const manifestB = buildVendorManifest({
      id: "22222222-2222-4222-8222-222222222222",
      slug: "sagar-chai-corner",
      business_name: "Sagar Chai Corner",
      logo_url: null,
      status: VendorStatus.APPROVED,
      personal_store_enabled: true,
    });

    expect(manifestA).not.toBeNull();
    expect(manifestB).not.toBeNull();
    expect(manifestA!.id).toBe("/store/sharma-fresh-mart/");
    expect(manifestA!.start_url).toBe("/store/sharma-fresh-mart/");
    expect(manifestA!.scope).toBe("/store/sharma-fresh-mart/");
    expect(manifestA!.display).toBe("standalone");
    expect(manifestA!.icons).toEqual([
      {
        src: "/store/sharma-fresh-mart/logo?size=192",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/store/sharma-fresh-mart/logo?size=512",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/store/sharma-fresh-mart/logo?size=192&purpose=maskable",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/store/sharma-fresh-mart/logo?size=512&purpose=maskable",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);

    expect(manifestB!.id).toBe("/store/sagar-chai-corner/");
    expect(manifestB!.id).not.toBe(manifestA!.id);
    // Even without an uploaded logo, icons stay vendor-scoped (never VegaMart global icons)
    expect(manifestB!.icons).toEqual([
      {
        src: "/store/sagar-chai-corner/logo?size=192",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/store/sagar-chai-corner/logo?size=512",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/store/sagar-chai-corner/logo?size=192&purpose=maskable",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/store/sagar-chai-corner/logo?size=512&purpose=maskable",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);
    for (const icon of [...manifestA!.icons, ...manifestB!.icons]) {
      expect(icon.src).not.toContain("/icons/");
    }
  });

  it("returns null for disabled or suspended vendors", () => {
    expect(
      buildVendorManifest({
        id: "v1",
        slug: "disabled-shop",
        business_name: "Disabled Shop",
        status: VendorStatus.APPROVED,
        personal_store_enabled: false,
      }),
    ).toBeNull();

    expect(
      buildVendorManifest({
        id: "v2",
        slug: "suspended-shop",
        business_name: "Suspended Shop",
        status: VendorStatus.SUSPENDED,
        personal_store_enabled: true,
      }),
    ).toBeNull();
  });

  it("serves application/manifest+json with no-store on GET /vendors/by-slug/:slug/manifest.webmanifest and returns 404 when disabled", async () => {
    db.vendorProfile.findFirst.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      slug: "sharma-fresh-mart",
      business_name: "Sharma Fresh Mart",
      description: "Fresh vegetables",
      logo_url: "https://cdn.example.com/logos/sharma.png",
      status: VendorStatus.APPROVED,
      personal_store_enabled: true,
    });

    const okRes = await request(app).get(
      "/api/v1/vendors/by-slug/sharma-fresh-mart/manifest.webmanifest",
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers["content-type"]).toContain("application/manifest+json");
    expect(okRes.headers["cache-control"]).toContain("no-store");
    const parsed = JSON.parse(okRes.text);
    expect(parsed.id).toBe("/store/sharma-fresh-mart/");
    expect(parsed.start_url).toBe("/store/sharma-fresh-mart/");
    expect(parsed.scope).toBe("/store/sharma-fresh-mart/");
    expect(parsed.name).toBe("Sharma Fresh Mart");

    db.vendorProfile.findFirst.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      slug: "sharma-fresh-mart",
      business_name: "Sharma Fresh Mart",
      status: VendorStatus.APPROVED,
      personal_store_enabled: false,
    });
    const disabledRes = await request(app).get(
      "/api/v1/vendors/by-slug/sharma-fresh-mart/manifest.webmanifest",
    );
    expect(disabledRes.status).toBe(404);
  });
});
