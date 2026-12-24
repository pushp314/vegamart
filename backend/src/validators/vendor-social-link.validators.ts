import { z } from "zod";

export const SOCIAL_PLATFORMS = [
  "instagram",
  "facebook",
  "whatsapp",
  "youtube",
  "telegram",
  "x",
  "linkedin",
  "website",
  "email",
  "custom",
] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

// Reject ASCII control chars that attackers use to obfuscate schemes like "java\tscript:"
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;
const UNSAFE_SCHEME_REGEX = /^(javascript|data|vbscript|file|blob|about):/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeAndValidateSocialUrl(
  rawUrl: string,
  platform?: SocialPlatform,
): { ok: true; url: string } | { ok: false; message: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, message: "Destination URL is required." };
  }
  if (trimmed.length > 500) {
    return { ok: false, message: "Destination URL must be 500 characters or fewer." };
  }
  if (CONTROL_CHARS_REGEX.test(trimmed)) {
    return { ok: false, message: "Destination URL contains invalid control characters." };
  }

  const collapsed = trimmed.replace(/\s+/g, "");
  if (UNSAFE_SCHEME_REGEX.test(collapsed)) {
    return { ok: false, message: "Unsafe URL scheme is not allowed." };
  }

  // Handle email links cleanly: either "user@example.com" or "mailto:user@example.com"
  if (platform === "email") {
    const emailCandidate = trimmed.toLowerCase().startsWith("mailto:")
      ? trimmed.slice(7).trim()
      : trimmed;
    if (UNSAFE_SCHEME_REGEX.test(emailCandidate) || emailCandidate.includes("?")) {
      return { ok: false, message: "Enter a valid email address or mailto: link." };
    }
    if (!EMAIL_REGEX.test(emailCandidate)) {
      return { ok: false, message: "Enter a valid email address." };
    }
    return { ok: true, url: `mailto:${emailCandidate}` };
  }

  // Custom links may use a safe mailto: address or http/https web URL
  if (trimmed.toLowerCase().startsWith("mailto:")) {
    if (platform && platform !== "custom") {
      return { ok: false, message: `Platform "${platform}" requires an http(s) URL.` };
    }
    const emailPart = trimmed.slice(7).trim();
    if (!EMAIL_REGEX.test(emailPart) || emailPart.includes("?")) {
      return { ok: false, message: "Enter a valid mailto: email address." };
    }
    return { ok: true, url: `mailto:${emailPart}` };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: "Destination URL must be a valid https:// or http:// URL." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, message: "Only https:// and http:// URLs are allowed." };
  }
  if (!parsed.hostname || parsed.hostname.trim().length === 0) {
    return { ok: false, message: "Destination URL must include a valid domain." };
  }

  return { ok: true, url: parsed.toString() };
}

export const SOCIAL_ICON_OPTIONS = [
  "instagram",
  "facebook",
  "whatsapp",
  "youtube",
  "telegram",
  "x",
  "linkedin",
  "website",
  "email",
  "link",
  "map-pin",
  "phone",
  "utensils",
  "shopping-bag",
  "message-circle",
  "star",
  "file-text",
  "store",
  "sparkles",
] as const;

export type SocialIconOption = (typeof SOCIAL_ICON_OPTIONS)[number];

export const socialIconSchema = z
  .string()
  .trim()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(SOCIAL_ICON_OPTIONS));

export const socialPlatformSchema = z
  .string()
  .trim()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(SOCIAL_PLATFORMS));

export const vendorSocialLinkParamsSchema = z
  .object({
    social_link_id: z.string().uuid("social_link_id must be a valid UUID."),
  })
  .strict();

export const createVendorSocialLinkSchema = z
  .object({
    platform: socialPlatformSchema,
    icon: socialIconSchema.optional().nullable(),
    label: z
      .string()
      .trim()
      .max(120, "Label must be 120 characters or fewer.")
      .optional()
      .nullable(),
    url: z.string().trim().min(1, "URL is required.").max(500),
    is_active: z.boolean().optional().default(true),
    sort_order: z.coerce.number().int().min(0).max(100000).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const check = normalizeAndValidateSocialUrl(data.url, data.platform);
    if (!check.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: check.message,
      });
    }
  });

export const updateVendorSocialLinkSchema = z
  .object({
    platform: socialPlatformSchema.optional(),
    icon: socialIconSchema.optional().nullable(),
    label: z
      .string()
      .trim()
      .max(120, "Label must be 120 characters or fewer.")
      .optional()
      .nullable(),
    url: z.string().trim().min(1, "URL cannot be empty.").max(500).optional(),
    is_active: z.boolean().optional(),
    sort_order: z.coerce.number().int().min(0).max(100000).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.url !== undefined) {
      const check = normalizeAndValidateSocialUrl(data.url, data.platform);
      if (!check.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["url"],
          message: check.message,
        });
      }
    }
  });

export const reorderVendorSocialLinksSchema = z
  .object({
    link_ids: z
      .array(z.string().uuid("Each social link id must be a valid UUID."))
      .min(1, "At least one social link id is required."),
  })
  .strict();

export type CreateVendorSocialLinkBody = z.infer<typeof createVendorSocialLinkSchema>;
export type UpdateVendorSocialLinkBody = z.infer<typeof updateVendorSocialLinkSchema>;
export type ReorderVendorSocialLinksBody = z.infer<typeof reorderVendorSocialLinksSchema>;
