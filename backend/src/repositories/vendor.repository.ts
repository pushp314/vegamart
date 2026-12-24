import { Prisma } from "@prisma/client";

import prisma from "../database/prisma";
import {
  dedupeById,
  normalizeCategoryToken,
  resolveCategoryInfo,
  vendorCategoryFilter,
} from "../utils/category-filter";
import {
  boundingBox,
  DEFAULT_DELIVERY_RADIUS_KM,
  evaluateVendorCoverage,
  hasValidCoordinates,
  resolveVendorCoordinates,
} from "../utils/geo";

const baseSelect = {
  id: true,
  user_id: true,
  business_name: true,
  slug: true,
  description: true,
  category_id: true,
  category: true,
  vendor_category: {
    select: {
      id: true,
      name: true,
      slug: true,
      parent_id: true,
    },
  },
  tags: true,
  logo_url: true,
  banner_url: true,
  address: true,
  landmark: true,
  city: true,
  state: true,
  country: true,
  pincode: true,
  latitude: true,
  longitude: true,
  delivery_radius_km: true,
  business_hours: true,
  min_order: true,
  delivery_fee: true,
  free_delivery_min_order: true,
  provides_delivery: true,
  advance_payment_percentage: true,
  delivery_options: true,
  delivery_configs: true,
  estimated_delivery_time: true,
  tax_rate: true,
  banner_urls: true,
  rating: true,
  review_count: true,
  is_open: true,
  auto_schedule_enabled: true,
  store_schedule: true,
  manual_override_status: true,
  manual_override_until: true,
  is_verified: true,
  is_sponsored: true,
  personal_store_enabled: true,
  sponsored_until: true,
  sponsored_priority: true,
  status: true,
  owner_name: true,
  phone: true,
  rejection_reason: true,
  available_from: true,
  available_to: true,
  roaming: true,
  commission_rate: true,
  membership_tier: true,
  membership_plan_id: true,
  membership_expires_at: true,
  bank_account_number: true,
  bank_ifsc: true,
  bank_account_holder_name: true,
  bank_name: true,
  upi_id: true,
  razorpay_account_id: true,
  payout_enabled: true,
  membership_plan: {
    select: {
      id: true,
      name: true,
      slug: true,
      price: true,
      billing_period: true,
      features: true,
      product_limit: true,
      commission_rate: true,
      includes_sponsorship: true,
    },
  },
  created_at: true,
  updated_at: true,
} as const;

export type VendorRow = {
  id: string;
  user_id: string;
  business_name: string;
  slug: string;
  description: string | null;
  category_id: string | null;
  category: string | null;
  vendor_category?: {
    id: string;
    name: string;
    slug: string;
    parent_id: string | null;
  } | null;
  tags: string | null;
  logo_url: string | null;
  banner_url: string | null;
  address: string;
  landmark: string | null;
  city: string;
  state: string;
  country: string;
  pincode: string;
  latitude: number | null;
  longitude: number | null;
  delivery_radius_km: number;
  business_hours: string | null;
  min_order: import("@prisma/client").Prisma.Decimal;
  delivery_fee: import("@prisma/client").Prisma.Decimal;
  free_delivery_min_order: import("@prisma/client").Prisma.Decimal | null;
  provides_delivery: boolean;
  advance_payment_percentage?: import("@prisma/client").Prisma.Decimal;
  delivery_options?: string[];
  delivery_configs?: any;
  estimated_delivery_time?: string | null;
  tax_rate?: import("@prisma/client").Prisma.Decimal | null;
  banner_urls?: string[];
  rating: number;
  review_count: number;
  is_open: boolean;
  auto_schedule_enabled?: boolean;
  store_schedule?: any;
  manual_override_status?: string | null;
  manual_override_until?: Date | null;
  store_availability?: any;
  is_verified: boolean;
  is_sponsored: boolean;
  personal_store_enabled: boolean;
  personal_store_eligible?: boolean;
  sponsored_until: Date | null;
  status: import("@prisma/client").VendorStatus;
  owner_name: string | null;
  phone: string | null;
  rejection_reason: string | null;
  available_from: string | null;
  available_to: string | null;
  roaming: boolean;
  commission_rate: import("@prisma/client").Prisma.Decimal;
  membership_tier: string;
  membership_plan_id: string | null;
  membership_expires_at: Date | null;
  bank_account_number?: string | null;
  bank_ifsc?: string | null;
  bank_account_holder_name?: string | null;
  bank_name?: string | null;
  upi_id?: string | null;
  razorpay_account_id?: string | null;
  payout_enabled?: boolean;
  membership_plan: {
    id: string;
    name: string;
    slug: string;
    price: import("@prisma/client").Prisma.Decimal;
    billing_period: string;
    features: import("@prisma/client").Prisma.JsonValue;
    product_limit: number;
    commission_rate: import("@prisma/client").Prisma.Decimal;
    includes_sponsorship: boolean;
  } | null;
  created_at: Date;
  updated_at: Date;
};

export async function findByUserId(userId: string): Promise<VendorRow | null> {
  const row = await prisma.vendorProfile.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: baseSelect,
  });
  return row as unknown as VendorRow | null;
}

export async function findById(id: string): Promise<VendorRow | null> {
  const row = await prisma.vendorProfile.findFirst({
    where: { id, deleted_at: null },
    select: baseSelect,
  });
  return row as unknown as VendorRow | null;
}

export async function findBySlug(slug: string): Promise<VendorRow | null> {
  const row = await prisma.vendorProfile.findFirst({
    where: { slug, deleted_at: null },
    select: baseSelect,
  });
  return row as unknown as VendorRow | null;
}

export async function listSlugs(exceptId?: string): Promise<Set<string>> {
  const rows = await prisma.vendorProfile.findMany({
    where: { ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { slug: true },
  });
  return new Set(rows.map((r) => r.slug));
}

export async function createVendor(data: {
  user_id: string;
  business_name: string;
  slug: string;
  description?: string | null;
  category_id?: string | null;
  category?: string | null;
  tags?: string | null;
  logo_url?: string | null;
  banner_url?: string | null;
  address: string;
  landmark?: string | null;
  city: string;
  state: string;
  country?: string;
  pincode: string;
  latitude?: number | null;
  longitude?: number | null;
  delivery_radius_km?: number;
  business_hours?: string | null;
  min_order?: number;
  delivery_fee?: number;
  free_delivery_min_order?: number | null;
  provides_delivery?: boolean;
  owner_name?: string | null;
  phone?: string | null;
  available_from?: string | null;
  available_to?: string | null;
  roaming?: boolean;
  estimated_delivery_time?: string | null;
  delivery_configs?: any;
}): Promise<VendorRow> {
  // If the previous profile for this user was soft-deleted (admin removed it and the
  // vendor re-registered), restore that row instead of failing on the unique user_id.
  const previous = await prisma.vendorProfile.findFirst({
    where: { user_id: data.user_id },
    orderBy: { created_at: "asc" },
  });
  if (previous && previous.deleted_at) {
    const row = await prisma.vendorProfile.update({
      where: { id: previous.id },
      data: {
        deleted_at: null,
        business_name: data.business_name,
        slug: data.slug,
        description: data.description ?? null,
        category_id: data.category_id ?? null,
        category: data.category ?? null,
        tags: data.tags ?? null,
        logo_url: data.logo_url ?? null,
        banner_url: data.banner_url ?? null,
        address: data.address,
        landmark: data.landmark ?? null,
        city: data.city,
        state: data.state,
        country: data.country ?? "India",
        pincode: data.pincode,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        delivery_radius_km: data.delivery_radius_km ?? 10,
        business_hours: data.business_hours ?? null,
        min_order: data.min_order ?? 0,
        delivery_fee: data.delivery_fee ?? 0,
        free_delivery_min_order: data.free_delivery_min_order ?? null,
        provides_delivery: data.provides_delivery ?? false,
        owner_name: data.owner_name ?? null,
        phone: data.phone ?? null,
        available_from: data.available_from ?? null,
        available_to: data.available_to ?? null,
        roaming: data.roaming ?? false,
        estimated_delivery_time: data.estimated_delivery_time ?? "20-30 mins",
        ...(data.delivery_configs !== undefined ? { delivery_configs: data.delivery_configs } : {}),
        status: "PENDING",
        is_open: false,
        personal_store_enabled: false,
      },
      select: baseSelect,
    });
    return row as unknown as VendorRow;
  }
  const row = await prisma.vendorProfile.create({
    data: {
      user_id: data.user_id,
      business_name: data.business_name,
      slug: data.slug,
      description: data.description ?? null,
      category_id: data.category_id ?? null,
      category: data.category ?? null,
      tags: data.tags ?? null,
      logo_url: data.logo_url ?? null,
      banner_url: data.banner_url ?? null,
      address: data.address,
      landmark: data.landmark ?? null,
      city: data.city,
      state: data.state,
      country: data.country ?? "India",
      pincode: data.pincode,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      delivery_radius_km: data.delivery_radius_km ?? 10,
      business_hours: data.business_hours ?? null,
      min_order: data.min_order ?? 0,
      delivery_fee: data.delivery_fee ?? 0,
      free_delivery_min_order: data.free_delivery_min_order ?? null,
      provides_delivery: data.provides_delivery ?? false,
      owner_name: data.owner_name ?? null,
      phone: data.phone ?? null,
      available_from: data.available_from ?? null,
      available_to: data.available_to ?? null,
      roaming: data.roaming ?? false,
      estimated_delivery_time: data.estimated_delivery_time ?? "20-30 mins",
      personal_store_enabled: false,
      ...(data.delivery_configs !== undefined ? { delivery_configs: data.delivery_configs } : {}),
    },
    select: baseSelect,
  });
  return row as unknown as VendorRow;
}

export async function updateVendor(id: string, data: Prisma.VendorProfileUpdateInput): Promise<VendorRow> {
  const row = await prisma.vendorProfile.update({
    where: { id },
    data,
    select: baseSelect,
  });
  return row as unknown as VendorRow;
}

export interface VendorFilter {
  q?: string;
  city?: string;
  lat?: number;
  lng?: number;
  category?: string;
  category_id?: string;
  subcategory_id?: string;
  isOpen?: boolean;
  status?: import("@prisma/client").VendorStatus;
  includeAll?: boolean;
  roaming?: boolean;
  sort?: string;
}

async function buildVendorWhere(
  filter: VendorFilter
): Promise<{ where: Prisma.VendorProfileWhereInput; empty: boolean }> {
  const where: Prisma.VendorProfileWhereInput = { deleted_at: null };
  const andConditions: Prisma.VendorProfileWhereInput[] = [];

  if (!filter.includeAll) {
    where.status = filter.status ?? "APPROVED";
  } else if (filter.status) {
    where.status = filter.status;
  }

  // Only apply city fallback filter when valid customer coordinates are absent
  if (filter.city && !hasValidCoordinates(filter.lat, filter.lng)) {
    where.city = { contains: filter.city, mode: "insensitive" };
  }
  if (filter.category && normalizeCategoryToken(filter.category) !== "all") {
    const trimmedCategory = filter.category.trim();
    andConditions.push({
      OR: [
        { vendor_category: { name: { equals: trimmedCategory, mode: "insensitive" } } },
        { vendor_category: { slug: { equals: trimmedCategory, mode: "insensitive" } } },
        { category_id: null, category: { equals: trimmedCategory, mode: "insensitive" } },
      ],
    });
  }
  const targetCategoryId = filter.subcategory_id ?? filter.category_id;
  if (targetCategoryId) {
    const info = await resolveCategoryInfo(targetCategoryId);
    if (info !== null) {
      if (info.empty) {
        return { where, empty: true };
      }
      andConditions.push(vendorCategoryFilter(info.categoryIds, info.tokens));
    } else {
      // Fallback when Prisma category model is mocked without findFirst
      andConditions.push({
        OR: [
          { category_id: targetCategoryId },
          { category: { equals: targetCategoryId, mode: "insensitive" } },
        ],
      });
    }
  }
  if (filter.isOpen !== undefined) {
    where.is_open = filter.isOpen;
  }
  if (filter.roaming !== undefined) {
    where.roaming = filter.roaming;
  }
  if (filter.q) {
    andConditions.push({
      OR: [
        { business_name: { contains: filter.q, mode: "insensitive" } },
        { slug: { contains: filter.q, mode: "insensitive" } },
        { description: { contains: filter.q, mode: "insensitive" } },
        { city: { contains: filter.q, mode: "insensitive" } },
      ],
    });
  }
  if (andConditions.length > 0) {
    where.AND = andConditions;
  }
  return { where, empty: false };
}

export async function getMaxApprovedRadiusKm(): Promise<number> {
  try {
    const agg = await prisma.vendorProfile.aggregate({
      where: { deleted_at: null, status: "APPROVED" },
      _max: { delivery_radius_km: true },
    });
    const maxVal = Number(agg?._max?.delivery_radius_km);
    return Number.isFinite(maxVal) && maxVal > 0 ? maxVal : DEFAULT_DELIVERY_RADIUS_KM;
  } catch {
    return DEFAULT_DELIVERY_RADIUS_KM;
  }
}

export async function attachFreshRoamingLocations<T extends { id: string; roaming?: boolean | null; latitude: number | null; longitude: number | null }>(
  rows: T[]
): Promise<Array<T & { daily_locations?: any[]; distance_km?: number }>> {
  const roamingIds = rows.filter((r) => r.roaming).map((r) => r.id);
  if (roamingIds.length === 0) return rows;
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dailyLocs = await prisma.vendorDailyLocation.findMany({
      where: {
        vendor_id: { in: roamingIds },
        broadcast_date: today,
        is_active: true,
      },
      orderBy: { updated_at: "desc" },
      select: {
        vendor_id: true,
        latitude: true,
        longitude: true,
        broadcast_date: true,
        is_active: true,
        updated_at: true,
      },
    });
    const byVendor = new Map<string, typeof dailyLocs>();
    for (const loc of dailyLocs) {
      const list = byVendor.get(loc.vendor_id) ?? [];
      list.push(loc);
      byVendor.set(loc.vendor_id, list);
    }
    return rows.map((row) => {
      const locs = byVendor.get(row.id);
      if (!locs || locs.length === 0) return row;
      const resolved = resolveVendorCoordinates({ ...row, daily_locations: locs });
      return {
        ...row,
        daily_locations: locs,
        latitude: resolved.latitude ?? row.latitude,
        longitude: resolved.longitude ?? row.longitude,
      };
    });
  } catch {
    return rows;
  }
}

export async function listVendors(
  filter: VendorFilter,
  skip: number,
  take: number
): Promise<{ rows: VendorRow[]; total: number }> {
  const { where, empty } = await buildVendorWhere(filter);
  if (empty) {
    return { rows: [], total: 0 };
  }

  if (hasValidCoordinates(filter.lat, filter.lng)) {
    const custLat = Number(filter.lat);
    const custLng = Number(filter.lng);
    const maxRadius = Math.max(DEFAULT_DELIVERY_RADIUS_KM, await getMaxApprovedRadiusKm());
    const bounds = boundingBox(custLat, custLng, maxRadius);
    const bboxAnd: Prisma.VendorProfileWhereInput = {
      OR: [
        {
          latitude: { not: null, gte: bounds.minLat, lte: bounds.maxLat },
          longitude: { not: null, gte: bounds.minLng, lte: bounds.maxLng },
        },
        { roaming: true },
      ],
    };
    const scopedWhere: Prisma.VendorProfileWhereInput = {
      ...where,
      AND: [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        bboxAnd,
      ],
    };

    const candidateRows = await prisma.vendorProfile.findMany({
      where: scopedWhere,
      select: baseSelect,
      orderBy: [{ is_sponsored: "desc" }, { sponsored_priority: "desc" }, { is_open: "desc" }, { rating: "desc" }, { created_at: "desc" }],
    });

    const deduped = dedupeById(candidateRows as unknown as VendorRow[]);
    const withRoaming = await attachFreshRoamingLocations(deduped);

    const coveredWithDist = withRoaming
      .map((vendor) => {
        const coords = resolveVendorCoordinates(vendor);
        if (!hasValidCoordinates(coords.latitude, coords.longitude)) {
          return null;
        }
        const coverage = evaluateVendorCoverage({
          customerLat: custLat,
          customerLng: custLng,
          customerCity: filter.city,
          vendorLat: coords.latitude,
          vendorLng: coords.longitude,
          vendorCity: vendor.city,
          deliveryRadiusKm: vendor.delivery_radius_km,
        });
        if (!coverage.isCovered) return null;
        return {
          vendor: {
            ...vendor,
            latitude: coords.latitude,
            longitude: coords.longitude,
            distance_km: coverage.roundedDistanceKm ?? undefined,
          } as VendorRow & { distance_km?: number },
          distanceKm: coverage.distanceKm ?? Infinity,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    coveredWithDist.sort((a, b) => {
      switch (filter.sort) {
        case "name":
        case "name_asc":
          return (a.vendor.business_name || "").localeCompare(b.vendor.business_name || "", undefined, { sensitivity: "base" });
        case "name_desc":
          return (b.vendor.business_name || "").localeCompare(a.vendor.business_name || "", undefined, { sensitivity: "base" });
        case "rating": {
          const rDiff = Number(b.vendor.rating ?? 0) - Number(a.vendor.rating ?? 0);
          if (rDiff !== 0) return rDiff;
          return Number(b.vendor.review_count ?? 0) - Number(a.vendor.review_count ?? 0);
        }
        case "newest":
          return new Date(b.vendor.created_at as any).getTime() - new Date(a.vendor.created_at as any).getTime();
        case "distance":
          return a.distanceKm - b.distanceKm;
        default: {
          const sDiff = Number(Boolean(b.vendor.is_sponsored)) - Number(Boolean(a.vendor.is_sponsored));
          if (sDiff !== 0) return sDiff;
          const oDiff = Number(Boolean(b.vendor.is_open)) - Number(Boolean(a.vendor.is_open));
          if (oDiff !== 0) return oDiff;
          return a.distanceKm - b.distanceKm;
        }
      }
    });

    const total = coveredWithDist.length;
    const paged = coveredWithDist.slice(skip, skip + take).map((e) => e.vendor);
    return { rows: paged, total };
  }

  const orderBy: Prisma.VendorProfileOrderByWithRelationInput[] = (() => {
    switch (filter.sort) {
      case "name":
      case "name_asc":
        return [{ business_name: "asc" }, { is_open: "desc" }];
      case "name_desc":
        return [{ business_name: "desc" }, { is_open: "desc" }];
      case "rating":
        return [{ rating: "desc" }, { review_count: "desc" }, { is_open: "desc" }];
      case "newest":
        return [{ created_at: "desc" }];
      default:
        return [
          { is_sponsored: "desc" },
          { sponsored_priority: "desc" },
          { is_open: "desc" },
          { rating: "desc" },
          { created_at: "desc" },
        ];
    }
  })();

  const [rows, total] = await Promise.all([
    prisma.vendorProfile.findMany({
      where,
      select: baseSelect,
      orderBy,
      skip,
      take,
    }),
    prisma.vendorProfile.count({ where }),
  ]);
  return { rows: dedupeById(rows as unknown as VendorRow[]), total };
}

export interface AdminVendorRow extends VendorRow {
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    kyc_records: Array<{
      id: string;
      type: string;
      documents: unknown;
      status: import("@prisma/client").KycStatus;
      verified_by: string | null;
      verified_at: Date | null;
      rejection_reason: string | null;
    }>;
  } | null;
}

export async function listVendorsAdmin(
  filter: VendorFilter,
  skip: number,
  take: number
): Promise<{ rows: AdminVendorRow[]; total: number }> {
  const { where, empty } = await buildVendorWhere(filter);
  if (empty) {
    return { rows: [], total: 0 };
  }

  const [rows, total] = await Promise.all([
    prisma.vendorProfile.findMany({
      where,
      select: {
        ...baseSelect,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            kyc_records: {
              where: { type: "vendor" },
              select: {
                id: true,
                type: true,
                documents: true,
                status: true,
                verified_by: true,
                verified_at: true,
                rejection_reason: true,
              },
            },
          },
        },
      },
      orderBy: [{ is_sponsored: "desc" }, { is_open: "desc" }, { rating: "desc" }, { created_at: "desc" }],
      skip,
      take,
    }),
    prisma.vendorProfile.count({ where }),
  ]);
  return { rows: rows as unknown as AdminVendorRow[], total };
}

export interface NearbyBoundingBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export async function listWithinBoundingBox(
  bounds: NearbyBoundingBox,
  isOpenOnly: boolean
): Promise<VendorRow[]> {
  const where: Prisma.VendorProfileWhereInput = {
    deleted_at: null,
    status: "APPROVED",
    OR: [
      {
        latitude: { not: null, gte: bounds.minLat, lte: bounds.maxLat },
        longitude: { not: null, gte: bounds.minLng, lte: bounds.maxLng },
      },
      { roaming: true },
    ],
  };
  if (isOpenOnly) {
    where.is_open = true;
  }
  const rows = await prisma.vendorProfile.findMany({
    where,
    select: baseSelect,
    orderBy: [{ is_sponsored: "desc" }, { rating: "desc" }, { review_count: "desc" }],
  });
  return attachFreshRoamingLocations(dedupeById(rows as unknown as VendorRow[]));
}

export async function countApproved(): Promise<number> {
  return prisma.vendorProfile.count({ where: { status: "APPROVED", deleted_at: null } });
}

export async function softDelete(id: string): Promise<void> {
  await prisma.vendorProfile.update({
    where: { id },
    data: { deleted_at: new Date() },
  });
}

export async function restore(id: string): Promise<VendorRow> {
  const row = await prisma.vendorProfile.update({
    where: { id },
    data: { deleted_at: null, status: "APPROVED" },
    select: baseSelect,
  });
  return row as unknown as VendorRow;
}

export interface AdminVendorStats {
  total_orders: number;
  active_orders: number;
  total_revenue: import("@prisma/client").Prisma.Decimal;
  /** Gross order item revenue (Σ items_subtotal − discount) for non-cancelled/non-failed orders. */
  item_revenue: import("@prisma/client").Prisma.Decimal;
  /** Net earnings = Σ all vendorEarning rows (positive earnings minus REFUND reversals). Authoritative payout basis. */
  total_earnings: import("@prisma/client").Prisma.Decimal;
  /** Σ positive (non-REFUND) vendorEarning rows, before refund reversals. */
  gross_earnings: import("@prisma/client").Prisma.Decimal;
  /** Total reversed (refunded) earnings, expressed as a positive number. */
  refunded_earnings: import("@prisma/client").Prisma.Decimal;
  pending_earnings: import("@prisma/client").Prisma.Decimal;
  product_count: number;
  out_of_stock_count: number;
  today_revenue: import("@prisma/client").Prisma.Decimal;
  weekly_revenue: import("@prisma/client").Prisma.Decimal;
  monthly_revenue: import("@prisma/client").Prisma.Decimal;
  today_earnings: import("@prisma/client").Prisma.Decimal;
  weekly_earnings: import("@prisma/client").Prisma.Decimal;
  monthly_earnings: import("@prisma/client").Prisma.Decimal;
}

export async function getVendorStats(id: string, monthFilter?: string): Promise<AdminVendorStats> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  
  let startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  let endOfMonth: Date | undefined;
  
  if (monthFilter) {
    const parts = monthFilter.split("-");
    const yearStr = parts[0] || "";
    const monthStr = parts[1] || "";
    startOfMonth = new Date(parseInt(yearStr), parseInt(monthStr) - 1, 1);
    endOfMonth = new Date(parseInt(yearStr), parseInt(monthStr), 0, 23, 59, 59, 999);
  }

  const nonCancelledWhere: import("@prisma/client").Prisma.OrderWhereInput = { vendor_id: id, status: { notIn: ["CANCELLED", "FAILED"] } };

  const [
    totalOrders,
    activeOrders,
    revenueAgg,
    earningsAgg,
    grossEarningsAgg,
    refundedEarningsAgg,
    pendingEarnings,
    itemRevenueAgg,
    productCount,
    outOfStock,
    todayRevenueAgg,
    weeklyRevenueAgg,
    monthlyRevenueAgg,
    todayEarnings,
    weeklyEarnings,
    monthlyEarnings,
  ] = await Promise.all([
    prisma.order.count({
      where: { vendor_id: id, status: { notIn: ["CANCELLED", "FAILED"] } },
    }),
    prisma.order.count({
      where: { vendor_id: id, status: { in: ["PENDING", "CONFIRMED", "PREPARING", "PACKED", "READY_FOR_PICKUP", "PICKED_UP", "OUT_FOR_DELIVERY"] } },
    }),
    prisma.order.aggregate({
      where: { vendor_id: id, status: { notIn: ["CANCELLED", "FAILED"] } },
      _sum: { total: true, delivery_fee: true },
    }),
    prisma.vendorEarning.aggregate({
      where: { vendor_id: id },
      _sum: { amount: true },
    }),
    prisma.vendorEarning.aggregate({
      where: { vendor_id: id, type: { not: "REFUND" } },
      _sum: { amount: true },
    }),
    prisma.vendorEarning.aggregate({
      where: { vendor_id: id, type: "REFUND" },
      _sum: { amount: true },
    }),
    prisma.vendorEarning.aggregate({
      where: { vendor_id: id, status: "PENDING" },
      _sum: { amount: true },
    }),
    prisma.order.aggregate({
      where: nonCancelledWhere,
      _sum: { items_subtotal: true, discount: true },
    }),
    prisma.product.count({ where: { vendor_id: id, deleted_at: null } }),
    prisma.product.count({
      where: { vendor_id: id, deleted_at: null, inventory: { some: { quantity: { lte: 0 } } } },
    }),
    prisma.order.aggregate({
      where: { vendor_id: id, status: { notIn: ["CANCELLED", "FAILED"] }, created_at: { gte: startOfToday, lte: now } },
      _sum: { total: true, delivery_fee: true },
    }),
    prisma.order.aggregate({
      where: { vendor_id: id, status: { notIn: ["CANCELLED", "FAILED"] }, created_at: { gte: startOfWeek, lte: now } },
      _sum: { total: true, delivery_fee: true },
    }),
    prisma.order.aggregate({
      where: { vendor_id: id, status: { notIn: ["CANCELLED", "FAILED"] }, created_at: { gte: startOfMonth, lte: endOfMonth } },
      _sum: { total: true, delivery_fee: true },
    }),
    prisma.vendorEarning.aggregate({
      where: { vendor_id: id, created_at: { gte: startOfToday, lte: now } },
      _sum: { amount: true },
    }),
    prisma.vendorEarning.aggregate({
      where: { vendor_id: id, created_at: { gte: startOfWeek, lte: now } },
      _sum: { amount: true },
    }),
    prisma.vendorEarning.aggregate({
      where: { vendor_id: id, created_at: { gte: startOfMonth, lte: endOfMonth } },
      _sum: { amount: true },
    }),
  ]);

  const refunded = refundedEarningsAgg._sum.amount ?? new Prisma.Decimal(0);
  const itemSubtotal = itemRevenueAgg._sum.items_subtotal ?? new Prisma.Decimal(0);
  const itemDiscount = itemRevenueAgg._sum.discount ?? new Prisma.Decimal(0);

  return {
    total_orders: totalOrders,
    active_orders: activeOrders,
    total_revenue: (revenueAgg._sum.total ?? new Prisma.Decimal(0)).minus(revenueAgg._sum.delivery_fee ?? new Prisma.Decimal(0)),
    item_revenue: itemSubtotal.minus(itemDiscount),
    total_earnings: earningsAgg._sum.amount ?? new Prisma.Decimal(0),
    gross_earnings: grossEarningsAgg._sum.amount ?? new Prisma.Decimal(0),
    refunded_earnings: refunded.negated(),
    pending_earnings: pendingEarnings._sum.amount ?? new Prisma.Decimal(0),
    product_count: productCount,
    out_of_stock_count: outOfStock,
    today_revenue: (todayRevenueAgg._sum.total ?? new Prisma.Decimal(0)).minus(todayRevenueAgg._sum.delivery_fee ?? new Prisma.Decimal(0)),
    weekly_revenue: (weeklyRevenueAgg._sum.total ?? new Prisma.Decimal(0)).minus(weeklyRevenueAgg._sum.delivery_fee ?? new Prisma.Decimal(0)),
    monthly_revenue: (monthlyRevenueAgg._sum.total ?? new Prisma.Decimal(0)).minus(monthlyRevenueAgg._sum.delivery_fee ?? new Prisma.Decimal(0)),
    today_earnings: todayEarnings._sum.amount ?? new Prisma.Decimal(0),
    weekly_earnings: weeklyEarnings._sum.amount ?? new Prisma.Decimal(0),
    monthly_earnings: monthlyEarnings._sum.amount ?? new Prisma.Decimal(0),
  };
}

export interface VendorDetail extends VendorRow {
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    avatar_url: string | null;
    status: string;
    is_verified: boolean;
    created_at: Date;
  } | null;
}

export async function getVendorDetail(id: string): Promise<VendorDetail | null> {
  const row = await prisma.vendorProfile.findFirst({
    where: { id, deleted_at: null },
    select: {
      ...baseSelect,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatar_url: true,
          status: true,
          is_verified: true,
          created_at: true,
        },
      },
    },
  });
  if (!row) return null;
  const { user, ...vendor } = row;
  return { ...(vendor as unknown as VendorRow), user: user as VendorDetail["user"] };
}
