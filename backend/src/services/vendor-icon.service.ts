import net from "node:net";
import sharp from "sharp";
import { VendorStatus } from "@prisma/client";

import { env } from "../config";
import log from "../config/logger";
import * as vendorRepo from "../repositories/vendor.repository";
import { downloadObject, extractKeyFromUrl, isR2Configured } from "../storage/r2.client";
import { ApiError } from "../utils/ApiError";
import { hasValidMagicBytes } from "../utils/file-validation";
import { HttpStatus } from "../utils/httpStatus";

export type VendorIconSize = 192 | 512;
export type VendorIconPurpose = "any" | "maskable";

const MAX_LOGO_FETCH_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_FETCH_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const ICON_CACHE_TTL_MS = 5 * 60 * 1000;
const ICON_CACHE_MAX_ENTRIES = 100;

interface CachedIconEntry {
  buffer: Buffer;
  expiresAt: number;
}

const iconMemoryCache = new Map<string, CachedIconEntry>();

const STORE_PALETTES = [
  { bg: "#059669", accent: "#065f46" },
  { bg: "#0284c7", accent: "#075985" },
  { bg: "#d97706", accent: "#92400e" },
  { bg: "#7c3aed", accent: "#4c1d95" },
  { bg: "#e11d48", accent: "#881337" },
  { bg: "#0d9488", accent: "#115e59" },
] as const;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }

  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const octets = lower.split(".").map(Number);
    const [a, b] = octets;
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 192 && b === 168) ||
      (a === 172 && b !== undefined && b >= 16 && b <= 31)
    ) {
      return true;
    }
  }
  if (ipVersion === 6) {
    if (lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80")) {
      return true;
    }
  }
  return false;
}

export function getAuthorizedAssetOrigins(): string[] {
  const origins = new Set<string>();

  const addUrlOrigin = (raw: string | undefined) => {
    if (!raw) return;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol === "https:") {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore invalid origin strings
    }
  };

  addUrlOrigin(env.R2_PUBLIC_URL);
  if (env.R2_BUCKET_NAME && env.R2_ACCOUNT_ID) {
    addUrlOrigin(`https://${env.R2_BUCKET_NAME}.${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`);
    addUrlOrigin(`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`);
  }
  if (env.TRUSTED_ASSET_ORIGINS) {
    for (const rawOrigin of env.TRUSTED_ASSET_ORIGINS.split(",")) {
      addUrlOrigin(rawOrigin);
    }
  }

  return Array.from(origins);
}

export function isAuthorizedAssetUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") {
    return false;
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return false;
  }

  const allowedOrigins = getAuthorizedAssetOrigins();
  return allowedOrigins.includes(parsed.origin);
}

function normalizeFetchedImageMime(rawContentType: string | null): string | null {
  if (!rawContentType) return null;
  const base = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "image/jpg") return "image/jpeg";
  return ALLOWED_FETCH_IMAGE_MIMES.has(base) ? base : null;
}

function detectSupportedImageMime(buffer: Buffer, declaredMime?: string | null): string | null {
  const normalizedDeclared = normalizeFetchedImageMime(declaredMime ?? null);
  if (normalizedDeclared && hasValidMagicBytes(normalizedDeclared, buffer)) {
    return normalizedDeclared;
  }
  for (const candidate of ALLOWED_FETCH_IMAGE_MIMES) {
    if (hasValidMagicBytes(candidate, buffer)) {
      return candidate;
    }
  }
  return null;
}

async function fetchTrustedLogoBuffer(logoUrl: string): Promise<Buffer | null> {
  // Prefer direct S3/R2 download when object key matches configured bucket
  const r2Key = extractKeyFromUrl(logoUrl);
  if (r2Key && isR2Configured()) {
    const obj = await downloadObject(r2Key);
    if (obj && obj.buffer.length > 0 && obj.buffer.length <= MAX_LOGO_FETCH_BYTES) {
      if (detectSupportedImageMime(obj.buffer, obj.contentType)) {
        return obj.buffer;
      }
      log.warn("[vendor-icon] R2 object failed image validation", {
        context: "pwa",
        key: r2Key,
      });
      return null;
    }
  }

  if (!isAuthorizedAssetUrl(logoUrl)) {
    log.warn("[vendor-icon] Blocked fetching vendor logo from unauthorized storage location", {
      context: "pwa",
      origin: (() => {
        try {
          return new URL(logoUrl).origin;
        } catch {
          return "invalid-url";
        }
      })(),
    });
    return null;
  }

  try {
    const upstream = await fetch(logoUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      return null;
    }
    const contentType = normalizeFetchedImageMime(upstream.headers.get("content-type"));
    if (!contentType) {
      return null;
    }
    const contentLengthHeader = upstream.headers.get("content-length");
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_LOGO_FETCH_BYTES) {
      return null;
    }
    const arrayBuf = await upstream.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length === 0 || buf.length > MAX_LOGO_FETCH_BYTES) {
      return null;
    }
    if (!detectSupportedImageMime(buf, contentType)) {
      return null;
    }
    return buf;
  } catch (error) {
    log.warn("[vendor-icon] Failed to fetch trusted vendor logo", {
      context: "pwa",
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export function deriveVendorInitials(businessName: string): string {
  const words = businessName
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "ST";
  if (words.length === 1) {
    return words[0]!.slice(0, 2).toUpperCase();
  }
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function pickStorePalette(slug: string) {
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return STORE_PALETTES[hash % STORE_PALETTES.length]!;
}

export async function renderVendorPlaceholderIcon(
  businessName: string,
  slug: string,
  size: VendorIconSize,
  purpose: VendorIconPurpose,
): Promise<Buffer> {
  const initials = escapeXml(deriveVendorInitials(businessName));
  const palette = pickStorePalette(slug);
  const radius = purpose === "maskable" ? 0 : Math.round(size * 0.22);
  const fontSize = Math.round(size * (purpose === "maskable" ? 0.34 : 0.4));
  const subtitleSize = Math.round(size * 0.09);
  const shortTag = escapeXml(
    businessName.trim().slice(0, 14).toUpperCase() || "STORE",
  );

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg}" />
      <stop offset="100%" stop-color="${palette.accent}" />
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="url(#bg)" />
  <text x="50%" y="${purpose === "maskable" ? "49%" : "48%"}" dominant-baseline="central" text-anchor="middle"
        font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        font-weight="800" font-size="${fontSize}" fill="#ffffff" letter-spacing="2">${initials}</text>
  <text x="50%" y="${purpose === "maskable" ? "74%" : "77%"}" dominant-baseline="central" text-anchor="middle"
        font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        font-weight="700" font-size="${subtitleSize}" fill="#ffffff" fill-opacity="0.88" letter-spacing="1.5">${shortTag}</text>
</svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function renderIconFromLogoBuffer(
  logoBuffer: Buffer,
  size: VendorIconSize,
  purpose: VendorIconPurpose,
): Promise<Buffer> {
  if (purpose === "maskable") {
    // Maskable icons require important artwork centered within an ~72% safe zone
    // on an opaque full-bleed square canvas so OS circular/squircle masks do not clip edges.
    const innerSize = Math.round(size * 0.72);
    const resizedInner = await sharp(logoBuffer)
      .rotate()
      .resize(innerSize, innerSize, {
        fit: "contain",
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      })
      .png()
      .toBuffer();

    const offset = Math.round((size - innerSize) / 2);
    return sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .composite([{ input: resizedInner, top: offset, left: offset }])
      .png()
      .toBuffer();
  }

  return sharp(logoBuffer)
    .rotate()
    .resize(size, size, {
      fit: "contain",
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    })
    .png()
    .toBuffer();
}

function cacheSet(key: string, buffer: Buffer) {
  if (iconMemoryCache.size >= ICON_CACHE_MAX_ENTRIES) {
    const oldestKey = iconMemoryCache.keys().next().value;
    if (oldestKey) iconMemoryCache.delete(oldestKey);
  }
  iconMemoryCache.set(key, {
    buffer,
    expiresAt: Date.now() + ICON_CACHE_TTL_MS,
  });
}

export function clearVendorIconCache() {
  iconMemoryCache.clear();
}

export const vendorIconService = {
  async getIconBySlug(
    slug: string,
    size: VendorIconSize,
    purpose: VendorIconPurpose,
  ): Promise<Buffer> {
    const vendor = await vendorRepo.findBySlug(slug);
    if (
      !vendor ||
      String(vendor.status).toUpperCase() !== VendorStatus.APPROVED ||
      !vendor.personal_store_enabled
    ) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        "Personal storefront icon is not available for this vendor.",
        { code: "PERSONAL_STORE_DISABLED" },
      );
    }

    const cacheKey = `${vendor.id}:${vendor.logo_url ?? "none"}:${size}:${purpose}`;
    const cached = iconMemoryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.buffer;
    }

    let pngBuffer: Buffer | null = null;
    if (vendor.logo_url) {
      const trustedBuffer = await fetchTrustedLogoBuffer(vendor.logo_url);
      if (trustedBuffer) {
        try {
          pngBuffer = await renderIconFromLogoBuffer(trustedBuffer, size, purpose);
        } catch (error) {
          log.warn("[vendor-icon] Failed resizing vendor logo; rendering store monogram placeholder", {
            context: "pwa",
            vendorId: vendor.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    if (!pngBuffer) {
      pngBuffer = await renderVendorPlaceholderIcon(
        vendor.business_name,
        vendor.slug,
        size,
        purpose,
      );
    }

    cacheSet(cacheKey, pngBuffer);
    return pngBuffer;
  },
};
