import { createHmac, timingSafeEqual } from "crypto";

import { env } from "../config";

const RIDER_TOKEN_PREFIX = "shop-rider-v1:";

/**
 * Generates an HMAC-SHA256 capability token scoped strictly to one order's
 * in-house shop-delivery rider view (/rider/:orderId).
 */
export function signRiderToken(orderId: string): string {
  const secret = env.JWT_ACCESS_SECRET;
  if (!secret || !orderId) return "";
  return createHmac("sha256", secret)
    .update(`${RIDER_TOKEN_PREFIX}${orderId}`)
    .digest("hex");
}

/**
 * Verifies a shop-rider token against the requested order identifier using a
 * constant-time comparison.
 */
export function verifyRiderToken(orderId: string, token: string): boolean {
  if (!orderId || !token) return false;
  const expected = signRiderToken(orderId);
  if (!expected || expected.length !== token.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(token, "utf8"));
  } catch {
    return false;
  }
}
