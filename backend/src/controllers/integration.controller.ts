import type { Request, Response } from "express";

import { cacheService } from "../database/cache";

import prisma from "../database/prisma";
import { integrationService } from "../services/integration.service";
import { vendorService } from "../services/vendor.service";
import { authService } from "../services/auth.service";
import { adminUserService } from "../services/admin-user.service";
import { adminVendorService } from "../services/admin-vendor.service";
import { adminDeliveryService } from "../services/admin-delivery.service";
import { sendCreated, sendSuccess } from "../utils/ApiResponse";
import asyncHandler from "../utils/asyncHandler";
import { buildPaginationMeta } from "../utils/pagination";
import type {
  CreateOrderAliasBody,
  RingBellBody,
  VendorKycBody,
  VendorRegisterBody,
} from "../validators/integration.validators";

// ---------------------------------------------------------------------------
// Admin CMS aliases (frontend-compatible)
// ---------------------------------------------------------------------------
export const createCmsBannerAlias = asyncHandler(async (req: Request, res: Response) => {
  const { title, type, link_url, image_url } = req.body as {
    title?: string | null;
    type?: string | null;
    link_url?: string | null;
    image_url: string;
  };
  const row = await prisma.cmsBanner.create({
    data: {
      title: title ?? null,
      position: type ?? null,
      link: link_url ?? null,
      image_url,
    },
  });
  return sendCreated(res, row, "Banner created.");
});

export const featureProductAlias = asyncHandler(async (req: Request, res: Response) => {
  const { is_featured } = req.body as { is_featured: boolean };
  const row = await prisma.product.update({
    where: { id: req.params.product_id as string },
    data: { is_featured },
    select: { id: true, name: true, is_featured: true },
  });
  return sendSuccess(res, row, { message: is_featured ? "Product featured." : "Product un-featured." });
});

// ---------------------------------------------------------------------------
// Auth OTP aliases (frontend-compatible)
// ---------------------------------------------------------------------------
export const sendLoginOtpAlias = asyncHandler(async (req: Request, res: Response) => {
  const { email, purpose } = req.body as { email: string; purpose?: string };
  await authService.resendOtp(email, (purpose ?? "LOGIN") as never, req);
  return sendSuccess(res, { ok: true }, { message: "OTP sent." });
});

export const verifyLoginOtpAlias = asyncHandler(async (req: Request, res: Response) => {
  const { email, otp } = req.body as { email: string; otp: string };
  const session = await authService.loginWithOtp(email, otp, req);
  return sendSuccess(res, session);
});

// ---------------------------------------------------------------------------
// Browse
// ---------------------------------------------------------------------------
export const listBanners = asyncHandler(async (_req: Request, res: Response) => {
  return sendSuccess(res, await integrationService.listBanners());
});

function parseOptionalQueryCoords(req: Request): { lat?: number; lng?: number } {
  const latRaw = req.query.lat;
  const lngRaw = req.query.lng;
  if (latRaw === undefined || lngRaw === undefined || latRaw === "" || lngRaw === "") {
    return {};
  }
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return {};
  return { lat, lng };
}

export const listTrendingProducts = asyncHandler(async (req: Request, res: Response) => {
  const city = (req.query.city as string)?.trim() || undefined;
  const coords = parseOptionalQueryCoords(req);
  const cacheKey =
    coords.lat !== undefined && coords.lng !== undefined
      ? `trending:${coords.lat.toFixed(3)}:${coords.lng.toFixed(3)}`
      : city
        ? `trending:${city.toLowerCase()}`
        : "trending:all";
  const result = await cacheService.remember(
    "product",
    cacheKey,
    async () => await integrationService.listTrendingProducts(city, coords),
    300 // 5 minutes cache
  );
  return sendSuccess(res, result);
});

export const listFeaturedProducts = asyncHandler(async (req: Request, res: Response) => {
  const city = (req.query.city as string)?.trim() || undefined;
  const coords = parseOptionalQueryCoords(req);
  return sendSuccess(res, await integrationService.listFeaturedProducts(city, coords));
});

// ---------------------------------------------------------------------------
// Recently viewed / recommended
// ---------------------------------------------------------------------------
export const addRecentlyViewed = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.addRecentlyViewed(
    req.user!.id,
    (req.body as { product_id: string }).product_id
  );
  return sendSuccess(res, data);
});

export const listRecentlyViewed = asyncHandler(async (req: Request, res: Response) => {
  const city = (req.query.city as string)?.trim() || undefined;
  const coords = parseOptionalQueryCoords(req);
  return sendSuccess(res, await integrationService.listRecentlyViewed(req.user!.id, city, coords));
});

export const listRecommended = asyncHandler(async (req: Request, res: Response) => {
  const city = (req.query.city as string)?.trim() || undefined;
  const coords = parseOptionalQueryCoords(req);
  return sendSuccess(res, await integrationService.listRecommended(req.user!.id, city, coords));
});

// ---------------------------------------------------------------------------
// Checkout + orders
// ---------------------------------------------------------------------------
export const createOrderAlias = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.createOrder(req.user!.id, req.body as CreateOrderAliasBody, req);
  return sendCreated(res, data, "Order created successfully.");
});

export const listVendorOrdersAlias = asyncHandler(async (req: Request, res: Response) => {
  const result = await integrationService.listVendorOrders(req.user!.id, {
    page: req.query.page ? Number(req.query.page) : undefined,
    per_page: req.query.per_page ? Number(req.query.per_page) : undefined,
    status: (req.query.status as string | undefined) ?? undefined,
  });
  return sendSuccess(res, result.rows, {
    pagination: buildPaginationMeta({ page: result.page, per_page: result.perPage }, result.total),
  });
});

export const reorderOrder = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.reorder(req.user!.id, req.params.id as string, req);
  return sendSuccess(res, data, { message: "Items added to your cart." });
});

export const returnOrder = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.requestReturn(req.user!.id, req.params.id as string, req);
  return sendSuccess(res, data, { message: "Return/refund requested successfully." });
});

// ---------------------------------------------------------------------------
// Vendor self-service
// ---------------------------------------------------------------------------
export const registerVendor = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.registerVendor(req.user!.id, req.body as VendorRegisterBody, req);
  return sendCreated(res, data, "Vendor application submitted.");
});

export const cancelVendorApplication = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.cancelVendorApplication(req.user!.id, req);
  return sendSuccess(res, data, { message: "Vendor application cancelled successfully." });
});

export const updateMyProfile = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.updateMyProfile(req.user!.id, req.body as Record<string, unknown>, req);
  return sendSuccess(res, data, { message: "Profile updated successfully." });
});

export const toggleAvailabilityAlias = asyncHandler(async (req: Request, res: Response) => {
  const input =
    typeof (req.body as any)?.is_open === "boolean" && Object.keys(req.body).length === 1
      ? (req.body as any).is_open
      : req.body;
  const data = await vendorService.setAvailability(req.user!.id, input, req);
  return sendSuccess(res, data, { message: "Availability updated." });
});

export const submitVendorKyc = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.submitVendorKyc(req.user!.id, req.body as VendorKycBody, req);
  return sendCreated(res, data, "KYC documents submitted.");
});

export const getVendorKyc = asyncHandler(async (req: Request, res: Response) => {
  return sendSuccess(res, await integrationService.getVendorKyc(req.user!.id));
});

export const getVendorEarnings = asyncHandler(async (req: Request, res: Response) => {
  return sendSuccess(res, await integrationService.getVendorEarnings(req.user!.id));
});

export const ringBell = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.ringBell(req.params.vendor_id as string, req.body as RingBellBody, req);
  return sendSuccess(res, data, { message: "Bell rung! The vendor has been notified." });
});

// ---------------------------------------------------------------------------
// Delivery partner
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Addresses under /users/me
// ---------------------------------------------------------------------------
export const listMyAddresses = asyncHandler(async (req: Request, res: Response) => {
  return sendSuccess(res, await integrationService.listMyAddresses(req.user!.id));
});

export const createMyAddress = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.createMyAddress(req.user!.id, req.body as Record<string, unknown>);
  return sendCreated(res, data, "Address created.");
});

export const updateMyAddress = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.updateMyAddress(req.user!.id, req.params.id as string, req.body as Record<string, unknown>);
  return sendSuccess(res, data, { message: "Address updated." });
});

export const removeMyAddress = asyncHandler(async (req: Request, res: Response) => {
  await integrationService.removeMyAddress(req.user!.id, req.params.id as string);
  return sendSuccess(res, { ok: true }, { message: "Address removed." });
});

export const setDefaultMyAddress = asyncHandler(async (req: Request, res: Response) => {
  const data = await integrationService.setDefaultAddress(req.user!.id, req.params.id as string);
  return sendSuccess(res, data, { message: "Default address updated." });
});

// ---------------------------------------------------------------------------
// Admin aliases (frontend-compatible)
// ---------------------------------------------------------------------------
export const listDeliveryPartnersAlias = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminDeliveryService.list(req.query as never);
  return sendSuccess(res, result.rows, {
    pagination: buildPaginationMeta({ page: result.page, per_page: result.perPage }, result.total),
  });
});

export const approveVendorAlias = asyncHandler(async (req: Request, res: Response) => {
  const data = await adminVendorService.review(req.user!.id, req.params.vendor_id as string, "approve", null, req);
  return sendSuccess(res, data, { message: "Vendor approved." });
});

export const rejectVendorAlias = asyncHandler(async (req: Request, res: Response) => {
  const reason = (req.body as { reason?: string | null }).reason ?? null;
  const data = await adminVendorService.review(req.user!.id, req.params.vendor_id as string, "reject", reason, req);
  return sendSuccess(res, data, { message: "Vendor rejected." });
});

export const suspendVendorAlias = asyncHandler(async (req: Request, res: Response) => {
  const reason = (req.body as { reason?: string | null }).reason ?? null;
  const data = await adminVendorService.suspend(req.user!.id, req.params.vendor_id as string, reason, req);
  return sendSuccess(res, data, { message: "Vendor suspended." });
});

export const toggleUserStatusAlias = asyncHandler(async (req: Request, res: Response) => {
  const isActive = (req.body as { is_active: boolean }).is_active;
  const data = isActive
    ? await adminUserService.activate(req.user!.id, req.params.user_id as string, req)
    : await adminUserService.suspend(req.user!.id, req.params.user_id as string, null, req);
  return sendSuccess(res, data, { message: isActive ? "User activated." : "User suspended." });
});

export const approveDeliveryAlias = asyncHandler(async (req: Request, res: Response) => {
  const data = await adminDeliveryService.review(req.user!.id, req.params.delivery_id as string, "approve", null, req);
  return sendSuccess(res, data, { message: "Delivery partner approved." });
});

export const rejectDeliveryAlias = asyncHandler(async (req: Request, res: Response) => {
  const data = await adminDeliveryService.review(req.user!.id, req.params.delivery_id as string, "reject", null, req);
  return sendSuccess(res, data, { message: "Delivery partner rejected." });
});
