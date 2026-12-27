import { z } from "zod";

function parseStrictFiniteNumber(val: unknown): unknown {
  if (val === undefined || val === null) return val;
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed === "") return Number.NaN; // Reject empty string instead of coercing to 0!
    return Number(trimmed);
  }
  return Number.NaN;
}

const optionalLatitudeSchema = z.preprocess(
  parseStrictFiniteNumber,
  z
    .number({ invalid_type_error: "latitude must be a valid finite number." })
    .finite("latitude must be finite.")
    .min(-90, "latitude must be between -90 and 90.")
    .max(90, "latitude must be between -90 and 90.")
    .optional()
    .nullable()
);

const optionalLongitudeSchema = z.preprocess(
  parseStrictFiniteNumber,
  z
    .number({ invalid_type_error: "longitude must be a valid finite number." })
    .finite("longitude must be finite.")
    .min(-180, "longitude must be between -180 and 180.")
    .max(180, "longitude must be between -180 and 180.")
    .optional()
    .nullable()
);

function isSafeHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

const baseAddressObjectSchema = z.object({
  label: z.string().trim().min(1, "label is required.").max(60),
  full_address: z.string().trim().min(1, "full_address is required.").max(400),
  landmark: z.string().trim().max(200).optional().nullable(),
  city: z.string().trim().max(100).optional().default("City"),
  state: z.string().trim().max(100).optional().default("State"),
  pincode: z.string().trim().max(10).optional().default("000000"),
  country: z.string().trim().max(60).default("India"),
  latitude: optionalLatitudeSchema,
  longitude: optionalLongitudeSchema,
  lat: optionalLatitudeSchema,
  lng: optionalLongitudeSchema,
  map_url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || isSafeHttpUrl(v), "map_url must be a valid http(s) URL.")
    .optional()
    .nullable(),
  exact_location: z.string().trim().max(500).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  is_default: z.boolean().optional(),
});

function validateCoordinatePairing(
  data: {
    latitude?: number | null;
    longitude?: number | null;
    lat?: number | null;
    lng?: number | null;
  },
  ctx: z.RefinementCtx
) {
  const lat = data.latitude !== undefined ? data.latitude : data.lat;
  const lng = data.longitude !== undefined ? data.longitude : data.lng;

  const hasLat = lat !== undefined && lat !== null;
  const hasLng = lng !== undefined && lng !== null;

  if (hasLat !== hasLng) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "latitude and longitude must be provided together as a valid pair.",
      path: [hasLat ? "longitude" : "latitude"],
    });
    return;
  }

  if (hasLat && hasLng && lat === 0 && lng === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Coordinates (0, 0) are not a valid delivery location.",
      path: ["latitude"],
    });
  }
}

export const addressIdParamsSchema = z
  .object({
    address_id: z.string().uuid("address_id must be a valid UUID."),
  })
  .strict();

export const createAddressSchema = baseAddressObjectSchema
  .passthrough()
  .superRefine(validateCoordinatePairing);

export const updateAddressSchema = baseAddressObjectSchema
  .partial()
  .passthrough()
  .superRefine(validateCoordinatePairing);

export type CreateAddressBody = z.infer<typeof createAddressSchema>;
export type UpdateAddressBody = z.infer<typeof updateAddressSchema>;
