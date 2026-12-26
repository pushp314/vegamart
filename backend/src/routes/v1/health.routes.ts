import { Router } from "express";

import {
  healthAll,
  healthCheck,
  healthDatabase,
  healthEmail,
  healthPayment,
  healthRedis,
  healthStorage,
  healthSystem,
} from "../../controllers/health.controller";
import { authenticate } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/rbac.middleware";
import { ROLES } from "../../constants/roles";

const router = Router();

// Public minimal liveness check (kept open for deploy scripts & load balancers).
router.get("/health", healthCheck);

// M-04: Restrict detailed diagnostic endpoints to admins outside local dev/test (incl. staging & production).
const diagnosticGuard =
  process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test"
    ? [authenticate, requireRole(ROLES.ADMIN, ROLES.SUPER_ADMIN)]
    : [];

router.get("/health/db", ...diagnosticGuard, healthDatabase);
router.get("/health/database", ...diagnosticGuard, healthDatabase);
router.get("/health/redis", ...diagnosticGuard, healthRedis);
router.get("/health/storage", ...diagnosticGuard, healthStorage);
router.get("/health/payment", ...diagnosticGuard, healthPayment);
router.get("/health/email", ...diagnosticGuard, healthEmail);
router.get("/health/system", ...diagnosticGuard, healthSystem);
router.get("/health/all", ...diagnosticGuard, healthAll);

export default router;
