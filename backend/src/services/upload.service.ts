import type { Request } from "express";
import sharp from "sharp";
import prisma from "../database/prisma";

import { AUDIT_ACTIONS } from "../constants/auth";
import { MAX_IMAGE_DIMENSION } from "../constants";
import log from "../config/logger";
import { auditService } from "./audit.service";
import { deleteObject, uploadObject } from "../storage/r2.client";
import { ApiError } from "../utils/ApiError";
import {
  buildObjectKey,
  sniffImageDimensions,
  validateUpload,
} from "../utils/file-validation";
import { HttpStatus } from "../utils/httpStatus";

const ALLOWED_FOLDERS = ["products", "vendors", "profiles", "categories", "documents", "invoices", "hero", "cms", "videos", "ads"] as const;

const FOLDER_MAX_WIDTH: Partial<Record<UploadFolder, number>> = {
  categories: 400,
  profiles: 400,
  products: 1000,
  vendors: 1200,
  hero: 1400,
  cms: 1400,
  ads: 1400,
};

async function optimizeImageToWebp(
  folder: UploadFolder,
  mime: string,
  buffer: Buffer
): Promise<{ buffer: Buffer; mime: string; width: number | null; height: number | null }> {
  if (mime === "image/gif" || mime === "image/svg+xml" || mime === "image/avif") {
    return { buffer, mime, width: null, height: null };
  }
  const maxWidth = FOLDER_MAX_WIDTH[folder];
  if (!maxWidth) {
    return { buffer, mime, width: null, height: null };
  }
  try {
    const { data, info } = await sharp(buffer)
      .rotate()
      .resize({ width: maxWidth, withoutEnlargement: true })
      .webp({ quality: folder === "hero" || folder === "cms" || folder === "ads" ? 82 : 80 })
      .toBuffer({ resolveWithObject: true });

    if (data.length < buffer.length || info.format === "webp") {
      return { buffer: data, mime: "image/webp", width: info.width, height: info.height };
    }
    return { buffer, mime, width: info.width, height: info.height };
  } catch (err) {
    log.warn(`[upload] sharp optimization skipped for ${folder} (${mime}): ${err instanceof Error ? err.message : String(err)}`);
    return { buffer, mime, width: null, height: null };
  }
}

export type UploadFolder = (typeof ALLOWED_FOLDERS)[number];

export const uploadService = {
  async uploadImage(
    userId: string,
    folder: UploadFolder,
    mime: string,
    buffer: Buffer,
    originalName: string,
    req: Request
  ): Promise<{ url: string; key: string; width: number | null; height: number | null; mime: string; size_bytes: number }> {
    this.ensureFolder(folder);
    validateUpload("image", mime, buffer);

    if (mime !== "image/gif" && mime !== "image/avif") {
      const dims = sniffImageDimensions(buffer);
      if (dims && (dims.width > MAX_IMAGE_DIMENSION || dims.height > MAX_IMAGE_DIMENSION)) {
        throw new ApiError(HttpStatus.BAD_REQUEST, `Image dimensions exceed ${MAX_IMAGE_DIMENSION}px.`, {
          code: "IMAGE_TOO_LARGE",
        });
      }
    }

    const userRole = (req.user?.role || "").toLowerCase();
    const isAdmin = userRole === "admin" || userRole === "super_admin";
    const isVendor = userRole === "vendor";
    if (!isAdmin && !isVendor && folder !== "profiles") {
      throw new ApiError(HttpStatus.FORBIDDEN, "You may only upload profile images to the profiles folder.", {
        code: "FORBIDDEN",
      });
    }
    if (isVendor && !isAdmin && (folder === "cms" || folder === "hero" || folder === "ads" || folder === "categories")) {
      throw new ApiError(HttpStatus.FORBIDDEN, "You do not have permission to upload to this folder.", {
        code: "FORBIDDEN",
      });
    }

    const optimized = await optimizeImageToWebp(folder, mime, buffer);
    const key = buildObjectKey(folder, originalName, optimized.mime);
    const url = await uploadObject({ key, body: optimized.buffer, contentType: optimized.mime });

    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.IMAGE_ADDED,
        entityType: "file",
        entityId: key,
        newValues: {
          url,
          folder,
          mime: optimized.mime,
          size_bytes: optimized.buffer.length,
          original_mime: mime,
          original_size_bytes: buffer.length,
        },
      },
      req
    );

    return {
      url,
      key,
      width: optimized.width,
      height: optimized.height,
      mime: optimized.mime,
      size_bytes: optimized.buffer.length,
    };
  },

  async uploadDocument(
    userId: string,
    folder: UploadFolder,
    mime: string,
    buffer: Buffer,
    originalName: string,
    req: Request
  ): Promise<{ url: string; key: string; mime: string; size_bytes: number }> {
    this.ensureFolder(folder);
    validateUpload("document", mime, buffer);

    const key = buildObjectKey(folder, originalName, mime);
    const url = await uploadObject({ key, body: buffer, contentType: mime });

    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.FILE_UPLOADED,
        entityType: "file",
        entityId: key,
        newValues: { url, folder, mime, size_bytes: buffer.length },
      },
      req
    );

    return { url, key, mime, size_bytes: buffer.length };
  },

  async uploadVideo(
    userId: string,
    folder: UploadFolder,
    mime: string,
    buffer: Buffer,
    originalName: string,
    req: Request
  ): Promise<{ url: string; key: string; mime: string; size_bytes: number }> {
    this.ensureFolder(folder);
    validateUpload("video", mime, buffer);

    const key = buildObjectKey(folder, originalName, mime);
    const url = await uploadObject({ key, body: buffer, contentType: mime });

    await auditService.record(
      {
        userId,
        action: AUDIT_ACTIONS.FILE_UPLOADED,
        entityType: "video",
        entityId: key,
        newValues: { url, folder, mime, size_bytes: buffer.length },
      },
      req
    );

    return { url, key, mime, size_bytes: buffer.length };
  },

  async deleteFile(userId: string, key: string, req: Request): Promise<void> {
    if (
      !key ||
      key.length > 500 ||
      key.includes("..") ||
      key.includes("\\") ||
      key.startsWith("/") ||
      !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)+\.[a-z0-9]{1,10}$/i.test(key)
    ) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Invalid file key.", { code: "INVALID_FILE_KEY" });
    }

    const userRole = (req.user?.role || "").toLowerCase();
    const isAdmin = userRole === "admin" || userRole === "super_admin";
    if (!isAdmin) {
      const suffix = `/${key}`;
      const ownerRecord = await prisma.user.findUnique({
        where: { id: userId },
        select: { avatar_url: true },
      });
      const isUserAvatar = Boolean(ownerRecord?.avatar_url && ownerRecord.avatar_url.endsWith(suffix));
      const isVendorAsset = await prisma.productImage.findFirst({
        where: {
          url: { endsWith: suffix },
          product: { vendor: { user_id: userId } },
        },
      });
      const isVendorProfileAsset = await prisma.vendorProfile.findFirst({
        where: {
          user_id: userId,
          OR: [
            { logo_url: { endsWith: suffix } },
            { banner_url: { endsWith: suffix } },
          ],
        },
      });
      if (!isUserAvatar && !isVendorAsset && !isVendorProfileAsset) {
        throw new ApiError(HttpStatus.FORBIDDEN, "You do not have permission to delete this file.", { code: "FORBIDDEN" });
      }
    }

    await deleteObject(key);
    await auditService.record(
      { userId, action: AUDIT_ACTIONS.FILE_DELETED, entityType: "file", entityId: key },
      req
    );
  },

  ensureFolder(folder: UploadFolder): void {
    if (!(ALLOWED_FOLDERS as readonly string[]).includes(folder)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Invalid upload folder.", { code: "INVALID_FOLDER" });
    }
  },

  isAllowedFolder(folder: string): folder is UploadFolder {
    return (ALLOWED_FOLDERS as readonly string[]).includes(folder);
  },
};
