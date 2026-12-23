import { Router } from "express";

import {
  createVendorReview,
  getVendorReviews,
  cancelVendorApplication,
  createVendor,
  getMyDashboard,
  getMyDailyLocation,
  getMyLocation,
  getMyMembership,
  getMyReviews,
  getMyVendor,
  getVendorById,
  listPublicVendorProductCategories,
  getVendorBySlug,
  getVendorIconBySlug,
  getVendorManifestBySlug,
  getVendorDailyLocation,
  getVendorEarnings,
  getVendorKyc,
  getVendorLocation,
  getVendorAnalytics,
  listVendors,
  nearbyDailyLocations,
  nearbyVendors,
  patchVendorLocation,
  purchaseMembership,
  removeDailyLocation,
  reviewVendor,
  ringBell,
  setVendorAvailability,
  submitVendorKyc,
  suspendVendor,
  updateMyVendor,
  cancelMembership,
  verifyMembershipPayment,
  updateVendorHours,
  updateVendorLocation,
  upsertDailyLocation,
  bulkUploadProducts,
  createSuspensionAppeal,
  getVendorWallet,
  requestVendorWithdrawal,
  updateVendorBankDetails,
  exportVendorWalletStatement,
  verifyUpi,
  verifyBank,
  getMonthlyInvoice,
} from "../../controllers/vendor.controller";
import { getServiceableCities } from "../../controllers/location.controller";
import { requirePermission, requireRole } from "../../middlewares/rbac.middleware";
import { requirePlan } from "../../middlewares/subscription.middleware";
import { authenticate, optionalAuthenticate, blockGuest } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate";
import { PERMISSIONS, ROLES } from "../../constants/roles";
import {
  createVendorSchema,
  listVendorsQuerySchema,
  nearbyVendorsQuerySchema,
  purchaseMembershipSchema,
  upsertDailyLocationSchema,
  updateVendorSchema,
  vendorAvailabilitySchema,
  vendorHoursSchema,
  vendorIdParamsSchema,
  vendorLocationSchema,
  vendorLocationUpdateSchema,
  vendorReviewSchema,
  listVendorReviewsQuerySchema,
  vendorSlugParamsSchema,
  vendorIconQuerySchema,
  verifyMembershipPaymentSchema,
} from "../../validators/vendor.validators";
import { vendorKycSchema, ringBellSchema } from "../../validators/integration.validators";
import { createReviewSchema } from "../../validators/product.validators";
import {
  createVendorCustomCategorySchema,
  updateVendorCustomCategorySchema,
  vendorCustomCategoryParamsSchema,
} from "../../validators/vendor-custom-category.validators";
import {
  createVendorSocialLinkSchema,
  reorderVendorSocialLinksSchema,
  updateVendorSocialLinkSchema,
  vendorSocialLinkParamsSchema,
} from "../../validators/vendor-social-link.validators";
import {
  createMyCustomCategory,
  deleteMyCustomCategory,
  listMyCustomCategories,
  listPublicVendorCustomCategories,
  updateMyCustomCategory,
} from "../../controllers/vendor-custom-category.controller";
import {
  createMySocialLink,
  deleteMySocialLink,
  listMySocialLinks,
  listPublicVendorSocialLinks,
  reorderMySocialLinks,
  updateMySocialLink,
} from "../../controllers/vendor-social-link.controller";
import { upload } from "../../middlewares/upload.middleware";

const router = Router();

// Public routes
router.get("/vendors/cities", getServiceableCities);
router.get("/locations/cities", getServiceableCities);
router.get("/vendors", validate({ query: listVendorsQuerySchema }), listVendors);
router.get("/vendors/nearby", optionalAuthenticate, validate({ query: nearbyVendorsQuerySchema }), nearbyVendors);
router.get("/vendors/by-slug/:slug", validate({ params: vendorSlugParamsSchema }), getVendorBySlug);
router.get(
  "/vendors/by-slug/:slug/manifest.webmanifest",
  validate({ params: vendorSlugParamsSchema }),
  getVendorManifestBySlug,
);
router.get(
  "/vendors/by-slug/:slug/icon",
  validate({ params: vendorSlugParamsSchema, query: vendorIconQuerySchema }),
  getVendorIconBySlug,
);

// Vendor self-service (must precede /vendors/:vendor_id)
router.get("/vendors/me", authenticate, getMyVendor);
router.delete("/vendors/me", authenticate, blockGuest, requireRole(ROLES.VENDOR), cancelVendorApplication);
router.post("/vendors", authenticate, requireRole(ROLES.VENDOR, ROLES.CUSTOMER), validate({ body: createVendorSchema }), createVendor);
router.put("/vendors/me", authenticate, validate({ body: updateVendorSchema }), updateMyVendor);
router.get("/vendors/me/kyc", authenticate, requireRole(ROLES.VENDOR), getVendorKyc);
router.post("/vendors/me/kyc", authenticate, blockGuest, requireRole(ROLES.VENDOR), validate({ body: vendorKycSchema }), submitVendorKyc);
router.get("/vendors/me/earnings", authenticate, requireRole(ROLES.VENDOR), getVendorEarnings);
router.get("/vendors/me/wallet", authenticate, requireRole(ROLES.VENDOR), getVendorWallet);
router.post("/vendors/me/withdrawals/request", authenticate, requireRole(ROLES.VENDOR), requestVendorWithdrawal);
router.put("/vendors/me/bank-details", authenticate, requireRole(ROLES.VENDOR), updateVendorBankDetails);
router.post("/vendors/me/verify-upi", authenticate, requireRole(ROLES.VENDOR), verifyUpi);
router.post("/vendors/me/verify-bank", authenticate, requireRole(ROLES.VENDOR), verifyBank);
router.get("/vendors/me/wallet/statement/export", authenticate, requireRole(ROLES.VENDOR), exportVendorWalletStatement);
router.get("/vendors/me/invoices/monthly", authenticate, requireRole(ROLES.VENDOR), getMonthlyInvoice);
router.get("/vendors/me/membership", authenticate, requireRole(ROLES.VENDOR), getMyMembership);
router.post(
  "/vendors/me/membership",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ body: purchaseMembershipSchema }),
  purchaseMembership
);
router.post(
  "/vendors/me/membership/verify",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ body: verifyMembershipPaymentSchema }),
  verifyMembershipPayment
);
router.post(
  "/vendors/me/membership/cancel",
  authenticate,
  requireRole(ROLES.VENDOR),
  cancelMembership
);
router.post(
  "/vendors/me/suspension-appeal",
  authenticate,
  requireRole(ROLES.VENDOR),
  createSuspensionAppeal
);
router.get("/vendors/location", authenticate, getMyLocation);
router.patch(
  "/vendors/location",
  authenticate,
  validate({ body: vendorLocationUpdateSchema }),
  patchVendorLocation
);
router.put(
  "/vendors/me/availability",
  authenticate,
  validate({ body: vendorAvailabilitySchema }),
  setVendorAvailability
);
router.put(
  "/vendors/me/location",
  authenticate,
  validate({ body: vendorLocationSchema }),
  updateVendorLocation
);

router.post(
  "/vendors/products/bulk-upload",
  authenticate,
  requireRole(ROLES.VENDOR),
  upload.single("file"),
  bulkUploadProducts
);

router.put("/vendors/me/hours", authenticate, validate({ body: vendorHoursSchema }), updateVendorHours);
router.get("/vendors/me/dashboard", authenticate, requireRole(ROLES.VENDOR), getMyDashboard);
router.get(
  "/vendors/me/analytics", 
  authenticate, 
  requireRole(ROLES.VENDOR), 
  requirePlan("premium"), 
  getVendorAnalytics
);
router.get("/vendors/me/reviews", authenticate, requireRole(ROLES.VENDOR), getMyReviews);

// Vendor custom categories (authenticated owner CRUD) — must precede /vendors/:vendor_id
router.get(
  "/vendors/me/custom-categories",
  authenticate,
  requireRole(ROLES.VENDOR),
  listMyCustomCategories
);
router.post(
  "/vendors/me/custom-categories",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ body: createVendorCustomCategorySchema }),
  createMyCustomCategory
);
router.patch(
  "/vendors/me/custom-categories/:custom_category_id",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ params: vendorCustomCategoryParamsSchema, body: updateVendorCustomCategorySchema }),
  updateMyCustomCategory
);
router.delete(
  "/vendors/me/custom-categories/:custom_category_id",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ params: vendorCustomCategoryParamsSchema }),
  deleteMyCustomCategory
);

// Vendor social media links (authenticated owner CRUD) — must precede /vendors/:vendor_id
router.get(
  "/vendors/me/social-links",
  authenticate,
  requireRole(ROLES.VENDOR),
  listMySocialLinks
);
router.post(
  "/vendors/me/social-links",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ body: createVendorSocialLinkSchema }),
  createMySocialLink
);
router.patch(
  "/vendors/me/social-links/reorder",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ body: reorderVendorSocialLinksSchema }),
  reorderMySocialLinks
);
router.patch(
  "/vendors/me/social-links/:social_link_id",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ params: vendorSocialLinkParamsSchema, body: updateVendorSocialLinkSchema }),
  updateMySocialLink
);
router.delete(
  "/vendors/me/social-links/:social_link_id",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ params: vendorSocialLinkParamsSchema }),
  deleteMySocialLink
);

// Daily Location (Location Broadcast) — must precede /vendors/:vendor_id
router.get("/vendors/me/daily-location", authenticate, requireRole(ROLES.VENDOR), getMyDailyLocation);
router.put(
  "/vendors/me/daily-location",
  authenticate,
  requireRole(ROLES.VENDOR),
  validate({ body: upsertDailyLocationSchema }),
  upsertDailyLocation,
);
router.delete("/vendors/me/daily-location", authenticate, requireRole(ROLES.VENDOR), removeDailyLocation);
router.get("/vendors/nearby/daily", optionalAuthenticate, validate({ query: nearbyVendorsQuerySchema }), nearbyDailyLocations);

router.get("/vendors/:vendor_id", validate({ params: vendorIdParamsSchema }), getVendorById);
router.get(
  "/vendors/:vendor_id/custom-categories",
  validate({ params: vendorIdParamsSchema }),
  listPublicVendorCustomCategories
);
router.get(
  "/vendors/:vendor_id/product-categories",
  validate({ params: vendorIdParamsSchema }),
  listPublicVendorProductCategories
);
router.get(
  "/vendors/:vendor_id/social-links",
  validate({ params: vendorIdParamsSchema }),
  listPublicVendorSocialLinks
);
router.get("/vendors/:vendor_id/location", validate({ params: vendorIdParamsSchema }), getVendorLocation);
router.get("/vendors/:vendor_id/daily-location", validate({ params: vendorIdParamsSchema }), getVendorDailyLocation);
router.post(
  "/vendors/:vendor_id/ring-bell",
  authenticate,
  validate({ params: vendorIdParamsSchema, body: ringBellSchema }),
  ringBell
);
router.get(
  "/vendors/:vendor_id/reviews",
  validate({ params: vendorIdParamsSchema, query: listVendorReviewsQuerySchema }),
  getVendorReviews
);
router.post(
  "/vendors/:vendor_id/reviews",
  authenticate,
  requireRole(ROLES.CUSTOMER),
  validate({ params: vendorIdParamsSchema, body: createReviewSchema }),
  createVendorReview
);

// Admin routes
router.post(
  "/vendors/:vendor_id/review",
  authenticate,
  requirePermission(PERMISSIONS.VENDORS_APPROVE),
  validate({ params: vendorIdParamsSchema, body: vendorReviewSchema }),
  reviewVendor
);
router.post(
  "/vendors/:vendor_id/suspend",
  authenticate,
  requirePermission(PERMISSIONS.VENDORS_UPDATE),
  validate({ params: vendorIdParamsSchema }),
  suspendVendor
);

export default router;
