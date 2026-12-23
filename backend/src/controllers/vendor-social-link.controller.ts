import type { Request, Response } from "express";

import { vendorSocialLinkService } from "../services/vendor-social-link.service";
import { sendCreated, sendNoContent, sendSuccess } from "../utils/ApiResponse";
import asyncHandler from "../utils/asyncHandler";
import type {
  CreateVendorSocialLinkBody,
  ReorderVendorSocialLinksBody,
  UpdateVendorSocialLinkBody,
} from "../validators/vendor-social-link.validators";

export const listMySocialLinks = asyncHandler(async (req: Request, res: Response) => {
  const links = await vendorSocialLinkService.listMine(req.user!.id);
  return sendSuccess(res, links);
});

export const listPublicVendorSocialLinks = asyncHandler(async (req: Request, res: Response) => {
  const { vendor_id } = req.params as { vendor_id: string };
  const links = await vendorSocialLinkService.listPublicForVendor(vendor_id);
  return sendSuccess(res, links);
});

export const createMySocialLink = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateVendorSocialLinkBody;
  const created = await vendorSocialLinkService.create(req.user!.id, body, req);
  return sendCreated(res, created, "Social link added successfully.");
});

export const updateMySocialLink = asyncHandler(async (req: Request, res: Response) => {
  const { social_link_id } = req.params as { social_link_id: string };
  const body = req.body as UpdateVendorSocialLinkBody;
  const updated = await vendorSocialLinkService.update(
    req.user!.id,
    social_link_id,
    body,
    req,
  );
  return sendSuccess(res, updated, { message: "Social link updated successfully." });
});

export const reorderMySocialLinks = asyncHandler(async (req: Request, res: Response) => {
  const { link_ids } = req.body as ReorderVendorSocialLinksBody;
  const links = await vendorSocialLinkService.reorder(req.user!.id, link_ids, req);
  return sendSuccess(res, links, { message: "Social links reordered successfully." });
});

export const deleteMySocialLink = asyncHandler(async (req: Request, res: Response) => {
  const { social_link_id } = req.params as { social_link_id: string };
  await vendorSocialLinkService.remove(req.user!.id, social_link_id, req);
  return sendNoContent(res);
});
