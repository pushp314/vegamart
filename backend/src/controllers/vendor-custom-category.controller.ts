import type { Request, Response } from "express";

import { vendorCustomCategoryService } from "../services/vendor-custom-category.service";
import { sendCreated, sendNoContent, sendSuccess } from "../utils/ApiResponse";
import asyncHandler from "../utils/asyncHandler";
import type {
  CreateVendorCustomCategoryBody,
  UpdateVendorCustomCategoryBody,
} from "../validators/vendor-custom-category.validators";

export const listMyCustomCategories = asyncHandler(async (req: Request, res: Response) => {
  const categories = await vendorCustomCategoryService.listMine(req.user!.id);
  return sendSuccess(res, categories);
});

export const listPublicVendorCustomCategories = asyncHandler(
  async (req: Request, res: Response) => {
    const { vendor_id } = req.params as { vendor_id: string };
    const categories = await vendorCustomCategoryService.listPublicForVendor(vendor_id);
    return sendSuccess(res, categories);
  },
);

export const createMyCustomCategory = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateVendorCustomCategoryBody;
  const created = await vendorCustomCategoryService.create(req.user!.id, body, req);
  return sendCreated(res, created, "Custom category created successfully.");
});

export const updateMyCustomCategory = asyncHandler(async (req: Request, res: Response) => {
  const { custom_category_id } = req.params as { custom_category_id: string };
  const body = req.body as UpdateVendorCustomCategoryBody;
  const updated = await vendorCustomCategoryService.update(
    req.user!.id,
    custom_category_id,
    body,
    req,
  );
  return sendSuccess(res, updated, { message: "Custom category updated successfully." });
});

export const deleteMyCustomCategory = asyncHandler(async (req: Request, res: Response) => {
  const { custom_category_id } = req.params as { custom_category_id: string };
  await vendorCustomCategoryService.remove(req.user!.id, custom_category_id, req);
  return sendNoContent(res);
});
