import { Router } from "express";

import { deleteImage, uploadDocument, uploadImage, uploadVideo } from "../../controllers/upload.controller";
import { authenticate, blockGuest } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/rbac.middleware";
import { ROLES } from "../../constants/roles";
import { upload, videoUpload } from "../../middlewares/upload.middleware";
import { validate } from "../../middlewares/validate";
import { deleteFileSchema, uploadFolderSchema } from "../../validators/upload.validators";

const router = Router();

// F-11: Guests must never upload or delete files.
router.post(
  "/upload/image",
  authenticate,
  blockGuest,
  upload.single("file"),
  validate({ body: uploadFolderSchema }),
  uploadImage
);
// Frontend-compatible alias: POST /uploads (multipart "file")
router.post(
  "/uploads",
  authenticate,
  blockGuest,
  upload.single("file"),
  validate({ body: uploadFolderSchema }),
  uploadImage
);
router.post(
  "/upload/video",
  authenticate,
  blockGuest,
  requireRole(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.VENDOR),
  videoUpload.single("file"),
  uploadVideo
);
router.post(
  "/upload/document",
  authenticate,
  blockGuest,
  requireRole(ROLES.VENDOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  upload.single("file"),
  validate({ body: uploadFolderSchema }),
  uploadDocument
);
router.delete(
  "/upload/image",
  authenticate,
  blockGuest,
  validate({ body: deleteFileSchema }),
  deleteImage
);

export default router;
