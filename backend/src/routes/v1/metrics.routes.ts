import { Router } from "express";

import { metricsSnapshot } from "../../controllers/metrics.controller";
import { authenticate } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/rbac.middleware";
import { ROLES } from "../../constants/roles";

const router = Router();

// M-04: Restrict /metrics to admins outside local dev/test (incl. staging & production).
if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
  router.get("/metrics", authenticate, requireRole(ROLES.ADMIN, ROLES.SUPER_ADMIN), metricsSnapshot);
} else {
  router.get("/metrics", metricsSnapshot);
}

export default router;
