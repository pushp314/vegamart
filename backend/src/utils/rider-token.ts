import { createHmac, timingSafeEqual } from "crypto";

import { env } from "../config";

const RIDER_TOKEN_PREFIX_V1 = "shop-rider-v1:";
const RIDER_TOKEN_PREFIX_V2 = "shop-rider-v2:";
const DEFAULT_RIDER_TOKEN_TTL_SECONDS = 72 * 60 * 60; // 72 hours

function signLegacyV1(orderId: string): string {
  const secret = env.JWT_ACCESS_SECRET;
  if (!secret || !orderId) return "";
  return createHmac("sha256", secret)
    .update(`${RIDER_TOKEN_PREFIX_V1}${orderId}`)
    .digest("hex");
}

/**
 * Generates an expiring HMAC-SHA256 capability token scoped strictly to one order's
 * in-house shop-delivery rider view (/rider/:orderId). Format: "<expEpoch>.<hmacHex>".
 */
export function signRiderToken(orderId: string, ttlSeconds = DEFAULT_RIDER_TOKEN_TTL_SECONDS): string {
  const secret = env.JWT_ACCESS_SECRET;
  if (!secret || !orderId) return "";
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = createHmac("sha256", secret)
    .update(`${RIDER_TOKEN_PREFIX_V2}${orderId}:${exp}`)
    .digest("hex");
  return `${exp}.${sig}`;
}

/**
 * Verifies a shop-rider token against the requested order identifier using a
 * constant-time comparison. Enforces expiry on v2 tokens while preserving legacy
 * v1 compatibility only when explicitly allowed during transition.
 */
export function verifyRiderToken(orderId: string, token: string): boolean {
  if (!orderId || !token) return false;
  const secret = env.JWT_ACCESS_SECRET;
  if (!secret) return false;

  if (token.includes(".")) {
    const [expStr, sigHex] = token.split(".");
    const exp = Number(expStr);
    if (!Number.isInteger(exp) || exp <= Math.floor(Date.now() / 1000) || !sigHex) {
      return false;
    }
    const expected = createHmac("sha256", secret)
      .update(`${RIDER_TOKEN_PREFIX_V2}${orderId}:${exp}`)
      .digest("hex");
    if (expected.length !== sigHex.length) return false;
    try {
      return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(sigHex, "utf8"));
    } catch {
      return false;
    }
  }

  // Legacy v1 grace window (disable via RIDER_TOKEN_ALLOW_LEGACY=false after active deliveries rotate)
  if (process.env.RIDER_TOKEN_ALLOW_LEGACY === "false") {
    return false;
  }
  const expectedV1 = signLegacyV1(orderId);
  if (!expectedV1 || expectedV1.length !== token.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expectedV1, "utf8"), Buffer.from(token, "utf8"));
  } catch {
    return false;
  }
}
