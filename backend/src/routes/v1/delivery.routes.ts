import { Router } from "express";

import {
  getMyStats,
  getMyEarnings,
  setAvailability,
  updateProfile,
  registerDelivery,
  applyDelivery,
  getDeliveryMe,
  listDeliveryRequests,
  listMyDeliveries,
  acceptDelivery,
  updateDeliveryStatus,
  notifyVendor,
  reportIssue,
  confirmPickup,
  updateDeliveryLocation,
  markDelivered,
  confirmCashPayment,
  submitDeliveryKyc,
  getDeliveryTracking,
  getDeliveryWallet,
  requestDeliveryWithdrawal,
  updateDeliveryBankDetails,
  exportDeliveryWalletStatement,
  verifyDeliveryUpi,
  verifyDeliveryBank,
  getCashInHand,
  submitCashSettlement,
  listMyCashSettlements,
  updateOrderRiderLocation,
  completeRiderOrderWithOtp,
} from "../../controllers/delivery.controller";
import { authenticate, authenticateOrRiderToken } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/rbac.middleware";
import { validate } from "../../middlewares/validate";
import { ROLES } from "../../constants/roles";
import { z } from "zod";
import {
  deliveryApplySchema,
  deliveryRegisterSchema,
  deliveryAcceptSchema,
  deliveryOrderStatusSchema,
  deliveryLocationSchema,
  deliveredOtpSchema,
  deliveryKycSchema,
  orderIdAliasParamsSchema,
  cashSettlementSubmitSchema,
} from "../../validators/integration.validators";

const router = Router();

const deliveryAvailabilitySchema = z.object({
  is_available: z.boolean(),
});

const deliveryProfileUpdateSchema = z.object({
  vehicle_type: z.string().trim().max(50).optional(),
  vehicle_number: z.string().trim().max(20).optional(),
  license_number: z.string().trim().max(30).optional(),
  base_delivery_fee: z.coerce.number().min(0).optional(),
  fee_per_km: z.coerce.number().min(0).optional(),
});

const deliveryEarningsQuerySchema = z.object({
  period: z.enum(["today", "week", "month", "all"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  per_page: z.coerce.number().int().min(1).max(100).optional(),
});

// Delivery partner self-service routes
router.get(
  "/delivery/me/stats",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  getMyStats
);

router.get(
  "/delivery/me/earnings",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ query: deliveryEarningsQuerySchema }),
  getMyEarnings
);

// Delivery Wallet & Payouts Hub
router.get("/delivery/me/wallet", authenticate, requireRole(ROLES.DELIVERY_PARTNER), getDeliveryWallet);
router.post("/delivery/me/withdrawals/request", authenticate, requireRole(ROLES.DELIVERY_PARTNER), requestDeliveryWithdrawal);
router.put("/delivery/me/bank-details", authenticate, requireRole(ROLES.DELIVERY_PARTNER), updateDeliveryBankDetails);
router.post("/delivery/me/verify-upi", authenticate, requireRole(ROLES.DELIVERY_PARTNER), verifyDeliveryUpi);
router.post("/delivery/me/verify-bank", authenticate, requireRole(ROLES.DELIVERY_PARTNER), verifyDeliveryBank);
router.get("/delivery/me/wallet/statement/export", authenticate, requireRole(ROLES.DELIVERY_PARTNER), exportDeliveryWalletStatement);

// Cash-In-Hand & Settlements
router.get("/delivery/me/cash-in-hand", authenticate, requireRole(ROLES.DELIVERY_PARTNER), getCashInHand);
router.post("/delivery/me/cash-settlements", authenticate, requireRole(ROLES.DELIVERY_PARTNER), validate({ body: cashSettlementSubmitSchema }), submitCashSettlement);
router.get("/delivery/me/cash-settlements", authenticate, requireRole(ROLES.DELIVERY_PARTNER), listMyCashSettlements);

router.put(
  "/delivery/orders/:id/accept",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ params: orderIdAliasParamsSchema, body: deliveryAcceptSchema }),
  acceptDelivery
);

router.put(
  "/delivery/me/availability",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ body: deliveryAvailabilitySchema }),
  setAvailability
);

router.put(
  "/delivery/me/profile",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ body: deliveryProfileUpdateSchema }),
  updateProfile
);

// Delivery operations
router.post("/delivery/register", authenticate, validate({ body: deliveryRegisterSchema }), registerDelivery);
router.post("/delivery/apply", authenticate, validate({ body: deliveryApplySchema }), applyDelivery);
router.get("/delivery/me", authenticate, requireRole(ROLES.DELIVERY_PARTNER), getDeliveryMe);
router.get("/delivery/requests", authenticate, requireRole(ROLES.DELIVERY_PARTNER), listDeliveryRequests);
router.get("/delivery/my-deliveries", authenticate, requireRole(ROLES.DELIVERY_PARTNER), listMyDeliveries);
router.put(
  "/delivery/orders/:id/status",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ params: orderIdAliasParamsSchema, body: deliveryOrderStatusSchema }),
  updateDeliveryStatus
);

router.post(
  "/delivery/orders/:id/sub-orders/:subId/notify-vendor",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  notifyVendor
);

router.post(
  "/delivery/orders/:id/sub-orders/:subId/report-issue",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  reportIssue
);

router.post(
  "/delivery/orders/:id/sub-orders/:subId/confirm-pickup",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  confirmPickup
);

router.put("/delivery/location", authenticate, requireRole(ROLES.DELIVERY_PARTNER), validate({ body: deliveryLocationSchema }), updateDeliveryLocation);
router.put(
  "/delivery/order/:id/delivered",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ params: orderIdAliasParamsSchema, body: deliveredOtpSchema }),
  markDelivered
);
router.put(
  "/delivery/orders/:id/delivered",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ params: orderIdAliasParamsSchema, body: deliveredOtpSchema }),
  markDelivered
);
router.post(
  "/delivery/orders/:id/confirm-cash",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ params: orderIdAliasParamsSchema }),
  confirmCashPayment
);
router.post(
  "/delivery/order/:id/confirm-cash",
  authenticate,
  requireRole(ROLES.DELIVERY_PARTNER),
  validate({ params: orderIdAliasParamsSchema }),
  confirmCashPayment
);
router.post("/delivery/me/kyc", authenticate, requireRole(ROLES.DELIVERY_PARTNER), validate({ body: deliveryKycSchema }), submitDeliveryKyc);
router.get("/delivery/order/:id/tracking", authenticateOrRiderToken, validate({ params: orderIdAliasParamsSchema }), getDeliveryTracking);
router.get("/delivery/orders/:id/tracking", authenticateOrRiderToken, validate({ params: orderIdAliasParamsSchema }), getDeliveryTracking);
router.post(
  "/delivery/order/:id/location",
  authenticateOrRiderToken,
  validate({ params: orderIdAliasParamsSchema, body: deliveryLocationSchema }),
  updateOrderRiderLocation
);
router.post(
  "/delivery/order/:id/complete-otp",
  authenticateOrRiderToken,
  validate({ params: orderIdAliasParamsSchema, body: deliveredOtpSchema }),
  completeRiderOrderWithOtp
);

export default router;
