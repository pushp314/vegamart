import { VendorStatus } from "@prisma/client";

export interface ManifestIconEntry {
  src: string;
  sizes: string;
  type?: string;
  purpose?: string;
}

export interface VendorWebAppManifest {
  id: string;
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: "standalone";
  orientation: "portrait";
  background_color: string;
  theme_color: string;
  categories: string[];
  icons: ManifestIconEntry[];
}

export function deriveShortStoreName(businessName: string): string {
  const cleaned = businessName.trim().replace(/\s+/g, " ");
  if (cleaned.length <= 12) return cleaned || "Store";
  const firstWord = cleaned.split(" ")[0] || "";
  if (firstWord.length >= 3 && firstWord.length <= 12) {
    return firstWord;
  }
  return cleaned.slice(0, 12).trim();
}

export function inferImageMimeType(url?: string | null): string | undefined {
  if (!url) return undefined;
  const clean = url.split("?")[0]?.split("#")[0]?.toLowerCase() ?? "";
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".webp")) return "image/webp";
  if (clean.endsWith(".jpg") || clean.endsWith(".jpeg")) return "image/jpeg";
  if (clean.endsWith(".svg")) return "image/svg+xml";
  return undefined;
}

export function buildVendorManifest(vendor: {
  id: string;
  slug: string;
  business_name: string;
  description?: string | null;
  logo_url?: string | null;
  status: VendorStatus | string;
  personal_store_enabled?: boolean | null;
}): VendorWebAppManifest | null {
  if (String(vendor.status).toUpperCase() !== VendorStatus.APPROVED) {
    return null;
  }
  if (!vendor.personal_store_enabled) {
    return null;
  }

  const slug = encodeURIComponent(vendor.slug);
  const storeScope = `/store/${slug}/`;
  const name = vendor.business_name.trim() || "Vendor Store";
  const shortName = deriveShortStoreName(name);
  const description =
    vendor.description?.trim() ||
    `Shop directly from ${name} on Vegamart.`;

  const icons: ManifestIconEntry[] = [];
  if (vendor.logo_url) {
    const inferredType = inferImageMimeType(vendor.logo_url);
    icons.push(
      {
        src: `/store/${slug}/logo?size=192`,
        sizes: "192x192",
        ...(inferredType ? { type: inferredType } : {}),
        purpose: "any",
      },
      {
        src: `/store/${slug}/logo?size=512`,
        sizes: "512x512",
        ...(inferredType ? { type: inferredType } : {}),
        purpose: "any",
      },
    );
  } else {
    icons.push(
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    );
  }

  icons.push(
    {
      src: "/icons/maskable-192.png",
      sizes: "192x192",
      type: "image/png",
      purpose: "maskable",
    },
    {
      src: "/icons/maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  );

  return {
    id: storeScope,
    name,
    short_name: shortName,
    description,
    start_url: storeScope,
    scope: storeScope,
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#16a34a",
    categories: ["shopping", "food"],
    icons,
  };
}
