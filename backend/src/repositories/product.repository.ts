import type { Prisma, PrismaClient } from "@prisma/client";

import prisma from "../database/prisma";

type DbClient = PrismaClient | Prisma.TransactionClient;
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
import {
  attachFreshRoamingLocations,
  getMaxApprovedRadiusKm,
} from "./vendor.repository";
import { calculateStoreAvailability } from "../utils/store-schedule";

const baseSelect = {
  id: true,
  vendor_id: true,
  category_id: true,
  subcategory_id: true,
  vendor_custom_category_id: true,
  vendor_custom_category: {
    select: {
      id: true,
      name: true,
      image_url: true,
    },
  },
  name: true,
  slug: true,
  description: true,
  price: true,
  mrp: true,
  unit: true,
  variants: true,
  tag: true,
  tax_rate: true,
  is_active: true,
  is_featured: true,
  is_vegetarian: true,
  rating: true,
  review_count: true,
  stock: true,
  total_stock: true,
  is_available: true,
  created_at: true,
  updated_at: true,
  images: {
    select: {
      id: true,
      url: true,
      alt_text: true,
      sort_order: true,
      is_primary: true,
    },
    orderBy: { sort_order: "asc" as const },
  },
  vendor: {
    select: {
      id: true,
      business_name: true,
      slug: true,
      personal_store_enabled: true,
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
      logo_url: true,
      status: true,
      is_sponsored: true,
      free_delivery_min_order: true,
      is_open: true,
      auto_schedule_enabled: true,
      store_schedule: true,
      manual_override_status: true,
      manual_override_until: true,
      provides_delivery: true,
      delivery_configs: true,
      city: true,
      state: true,
      latitude: true,
      longitude: true,
      delivery_radius_km: true,
    },
  },
} as const;

export type ProductRow = {
  id: string;
  vendor_id: string;
  category_id: string;
  subcategory_id: string | null;
  vendor_custom_category_id?: string | null;
  vendor_custom_category?: {
    id: string;
    name: string;
    image_url: string | null;
  } | null;
  name: string;
  slug: string;
  description: string | null;
  price: import("@prisma/client").Prisma.Decimal;
  mrp: import("@prisma/client").Prisma.Decimal;
  unit: string;
  variants: any | null;
  tag: string | null;
  tax_rate?: import("@prisma/client").Prisma.Decimal | number | null;
  is_active: boolean;
  is_featured: boolean;
  is_vegetarian: boolean | null;
  rating: number;
  review_count: number;
  stock: number;
  total_stock: number;
  is_available: boolean;
  created_at: Date;
  updated_at: Date;
  images: Array<{
    id: string;
    url: string;
    alt_text: string | null;
    sort_order: number;
    is_primary: boolean;
  }>;
  vendor?: {
    id: string;
    business_name: string;
    category_id?: string | null;
    category?: string | null;
    vendor_category?: {
      id: string;
      name: string;
      slug: string;
      parent_id: string | null;
    } | null;
    logo_url: string | null;
    status: import("@prisma/client").VendorStatus;
    is_sponsored?: boolean;
    free_delivery_min_order?: import("@prisma/client").Prisma.Decimal | null;
    is_open?: boolean;
    auto_schedule_enabled?: boolean;
    store_schedule?: any;
    manual_override_status?: string | null;
    manual_override_until?: Date | null;
    store_availability?: any;
    provides_delivery?: boolean;
    delivery_configs?: any;
    city?: string;
    state?: string;
    latitude?: number | null;
    longitude?: number | null;
    delivery_radius_km?: number;
  } | null;
};

function mapRow(row: unknown): ProductRow {
  const p = row as any;
  if (p && p.vendor) {
    if (p.vendor.vendor_category?.name) {
      p.vendor.category = p.vendor.vendor_category.name;
    }
    const availability = calculateStoreAvailability(p.vendor);
    p.vendor.is_open = availability.isOpen;
    p.vendor.store_availability = availability;
  }
  return p as ProductRow;
}

export async function findById(
  id: string,
  db: DbClient = prisma,
): Promise<ProductRow | null> {
  const row = await db.product.findFirst({
    where: { id, deleted_at: null },
    select: baseSelect,
  });
  return row ? mapRow(row) : null;
}

export async function findByIdIncludingDeleted(
  id: string,
): Promise<ProductRow | null> {
  const row = await prisma.product.findFirst({
    where: { id },
    select: baseSelect,
  });
  return row ? mapRow(row) : null;
}

export async function listSlugs(
  vendorId: string,
  exceptId?: string,
): Promise<Set<string>> {
  const rows = await prisma.product.findMany({
    where: {
      vendor_id: vendorId,
      ...(exceptId ? { NOT: { id: exceptId } } : {}),
    },
    select: { slug: true },
  });
  return new Set(rows.map((r) => r.slug));
}

export async function countForVendor(vendorId: string): Promise<number> {
  return prisma.product.count({
    where: { vendor_id: vendorId, deleted_at: null },
  });
}

const BRAND_KEYWORD_MAP: Record<string, string[]> = {
  apple: ["apple", "iphone", "ipad", "airpods", "macbook", "mac mini", "imac"],
  samsung: ["samsung", "galaxy"],
  oneplus: ["oneplus", "one plus"],
  xiaomi: ["xiaomi", "redmi", "xiaomi mi", "mi note", "mi 1"],
  redmi: ["redmi", "xiaomi"],
  realme: ["realme"],
  vivo: ["vivo"],
  oppo: ["oppo"],
  motorola: ["motorola", "moto "],
  google: ["google pixel", "pixel"],
  nothing: ["nothing"],
  poco: ["poco"],
  iqoo: ["iqoo"],
  honor: ["honor"],
  nokia: ["nokia"],
  infinix: ["infinix"],
  tecno: ["tecno"],
  asus: ["asus", "rog phone", "zenfone"],
  sony: ["sony", "xperia"],
};

function resolveBrandKeywords(rawBrand: string): string[] {
  const normalized = rawBrand.trim().toLowerCase();
  if (!normalized || normalized === "all") return [];
  const mapped = BRAND_KEYWORD_MAP[normalized];
  if (mapped && mapped.length > 0) return mapped;
  return [rawBrand.trim()];
}

export interface ProductListFilter {
  q?: string;
  city?: string;
  lat?: number;
  lng?: number;
  vendorId?: string;
  categoryId?: string;
  subcategoryId?: string;
  vendorCustomCategoryId?: string;
  vendorCategoryId?: string;
  vendorCategory?: string;
  minPrice?: number;
  maxPrice?: number;
  brand?: string;
  isVegetarian?: boolean;
  isAvailable?: boolean;
  isActive?: boolean;
  isFeatured?: boolean;
  tag?: string;
  sort?: string;
  includeInactive?: boolean;
  vendorIsOpen?: boolean;
}

export async function listProducts(
  filter: ProductListFilter,
  skip: number,
  take: number,
): Promise<{ rows: ProductRow[]; total: number }> {
  const where: Prisma.ProductWhereInput = { deleted_at: null };
  const andConditions: Prisma.ProductWhereInput[] = [];
  const vendorAndConditions: Prisma.VendorProfileWhereInput[] = [];

  if (filter.vendorCategoryId) {
    const info = await resolveCategoryInfo(filter.vendorCategoryId);
    if (info !== null) {
      if (info.empty) {
        return { rows: [], total: 0 };
      }
      vendorAndConditions.push(vendorCategoryFilter(info.categoryIds, info.tokens));
    } else {
      vendorAndConditions.push({ category_id: filter.vendorCategoryId });
    }
  }
  if (filter.vendorCategory && normalizeCategoryToken(filter.vendorCategory) !== "all") {
    const trimmed = filter.vendorCategory.trim();
    vendorAndConditions.push({
      OR: [
        { vendor_category: { name: { equals: trimmed, mode: "insensitive" } } },
        { vendor_category: { slug: { equals: trimmed, mode: "insensitive" } } },
        { category_id: null, category: { equals: trimmed, mode: "insensitive" } },
      ],
    });
  }

  if (!filter.includeInactive) {
    where.is_active = true;
    where.is_available = true;
    const hasCoords = hasValidCoordinates(filter.lat, filter.lng) && !filter.vendorId;
    const vendorFilter: Prisma.VendorProfileWhereInput = {
      status: "APPROVED",
      deleted_at: null,
    };
    if (filter.city && !hasCoords) {
      vendorFilter.city = { contains: filter.city, mode: "insensitive" };
    }
    // Only apply is_open filter when NOT querying for a specific vendor
    // When vendorId is provided, we want to show all products for that vendor regardless of open status
    if (!filter.vendorId && filter.vendorIsOpen !== false) {
      vendorFilter.is_open = true;
    }
    if (vendorAndConditions.length > 0) {
      vendorFilter.AND = vendorAndConditions;
    }
    if (hasCoords) {
      const custLat = Number(filter.lat);
      const custLng = Number(filter.lng);
      const maxRadius = Math.max(DEFAULT_DELIVERY_RADIUS_KM, await getMaxApprovedRadiusKm());
      const bounds = boundingBox(custLat, custLng, maxRadius);
      const candidateVendors = await prisma.vendorProfile.findMany({
        where: {
          ...vendorFilter,
          OR: [
            {
              latitude: { not: null, gte: bounds.minLat, lte: bounds.maxLat },
              longitude: { not: null, gte: bounds.minLng, lte: bounds.maxLng },
            },
            { roaming: true },
          ],
        },
        select: {
          id: true,
          city: true,
          latitude: true,
          longitude: true,
          delivery_radius_km: true,
          roaming: true,
        },
      });
      const withRoaming = await attachFreshRoamingLocations(candidateVendors as any);
      const coveredVendorIds = withRoaming
        .filter((v: any) => {
          const coords = resolveVendorCoordinates(v);
          if (!hasValidCoordinates(coords.latitude, coords.longitude)) return false;
          const cov = evaluateVendorCoverage({
            customerLat: custLat,
            customerLng: custLng,
            customerCity: filter.city,
            vendorLat: coords.latitude,
            vendorLng: coords.longitude,
            vendorCity: v.city,
            deliveryRadiusKm: v.delivery_radius_km,
          });
          return cov.isCovered;
        })
        .map((v: any) => v.id);

      if (coveredVendorIds.length === 0) {
        return { rows: [], total: 0 };
      }
      vendorFilter.id = { in: coveredVendorIds };
    }
    where.vendor = vendorFilter;
  } else if (vendorAndConditions.length > 0) {
    where.vendor = { deleted_at: null, AND: vendorAndConditions };
  }

  if (filter.vendorId) where.vendor_id = filter.vendorId;
  if (filter.categoryId) where.category_id = filter.categoryId;
  if (filter.vendorCustomCategoryId) {
    where.vendor_custom_category_id = filter.vendorCustomCategoryId;
  }
  if (filter.subcategoryId) {
    if (filter.vendorCategoryId) {
      andConditions.push({
        OR: [
          { subcategory_id: filter.subcategoryId },
          { category_id: filter.subcategoryId },
        ],
      });
    } else {
      where.subcategory_id = filter.subcategoryId;
    }
  }
  if (filter.tag) where.tag = filter.tag;
  if (filter.isVegetarian !== undefined)
    where.is_vegetarian = filter.isVegetarian;
  if (filter.isAvailable !== undefined) where.is_available = filter.isAvailable;
  if (filter.minPrice !== undefined || filter.maxPrice !== undefined) {
    where.price = {
      ...(filter.minPrice !== undefined ? { gte: filter.minPrice } : {}),
      ...(filter.maxPrice !== undefined ? { lte: filter.maxPrice } : {}),
    };
  }
  if (filter.brand) {
    const brandKeywords = resolveBrandKeywords(filter.brand);
    if (brandKeywords.length > 0) {
      andConditions.push({
        OR: brandKeywords.flatMap((kw) => [
          { name: { contains: kw, mode: "insensitive" } },
          { slug: { contains: kw, mode: "insensitive" } },
          { tag: { contains: kw, mode: "insensitive" } },
          { description: { contains: kw, mode: "insensitive" } },
        ]),
      });
    }
  }
  if (filter.q) {
    const qClean = filter.q.trim();
    if (qClean) {
      andConditions.push({
        OR: [
          { name: { contains: qClean, mode: "insensitive" } },
          { slug: { contains: qClean, mode: "insensitive" } },
          { description: { contains: qClean, mode: "insensitive" } },
          { tag: { contains: qClean, mode: "insensitive" } },
          { search_vector: { contains: qClean, mode: "insensitive" } },
          { category: { name: { contains: qClean, mode: "insensitive" } } },
        ],
      });
    }
  }
  if (andConditions.length > 0) {
    where.AND = andConditions;
  }

  const orderBy = buildOrderBy(filter.sort);
  const [rows, total] = await Promise.all([
    prisma.product.findMany({
      where,
      select: baseSelect,
      orderBy,
      skip,
      take,
    }),
    prisma.product.count({ where }),
  ]);
  return { rows: dedupeById(rows.map(mapRow)), total };
}

export async function listProductsAdmin(
  filter: ProductListFilter,
  skip: number,
  take: number,
): Promise<{ rows: ProductRow[]; total: number }> {
  const where: Prisma.ProductWhereInput = { deleted_at: null };

  if (filter.vendorId) where.vendor_id = filter.vendorId;
  if (filter.categoryId) where.category_id = filter.categoryId;
  if (filter.vendorCustomCategoryId) {
    where.vendor_custom_category_id = filter.vendorCustomCategoryId;
  }
  if (filter.isActive !== undefined) where.is_active = filter.isActive;
  if (filter.isFeatured !== undefined) where.is_featured = filter.isFeatured;
  if (filter.isAvailable !== undefined) where.is_available = filter.isAvailable;
  if (filter.q) {
    const qClean = filter.q.trim();
    if (qClean) {
      where.OR = [
        { name: { contains: qClean, mode: "insensitive" } },
        { slug: { contains: qClean, mode: "insensitive" } },
        { description: { contains: qClean, mode: "insensitive" } },
        { tag: { contains: qClean, mode: "insensitive" } },
        { search_vector: { contains: qClean, mode: "insensitive" } },
        { category: { name: { contains: qClean, mode: "insensitive" } } },
      ];
    }
  }

  const orderBy = buildOrderBy(filter.sort);
  const [rows, total] = await Promise.all([
    prisma.product.findMany({
      where,
      select: {
        ...baseSelect,
        vendor: { select: { id: true, business_name: true, slug: true } },
        category: { select: { id: true, name: true, slug: true } },
      },
      orderBy,
      skip,
      take,
    }),
    prisma.product.count({ where }),
  ]);
  return { rows: rows as unknown as ProductRow[], total };
}

export async function listByVendor(
  vendorId: string,
  includeInactive: boolean,
  q: string | undefined,
  skip: number,
  take: number,
  vendorCustomCategoryId?: string,
): Promise<{ rows: ProductRow[]; total: number }> {
  const where: Prisma.ProductWhereInput = {
    vendor_id: vendorId,
    deleted_at: null,
  };
  if (!includeInactive) {
    where.is_active = true;
  }
  if (vendorCustomCategoryId) {
    where.vendor_custom_category_id = vendorCustomCategoryId;
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.product.findMany({
      where,
      select: baseSelect,
      orderBy: [{ created_at: "desc" }],
      skip,
      take,
    }),
    prisma.product.count({ where }),
  ]);
  return { rows: rows.map(mapRow), total };
}

export async function listByVendorIds(
  vendorIds: string[],
  options: {
    categoryId?: string;
    q?: string;
    skip?: number;
    take?: number;
  } = {},
): Promise<{ rows: ProductRow[]; total: number }> {
  if (vendorIds.length === 0) {
    return { rows: [], total: 0 };
  }
  const where: Prisma.ProductWhereInput = {
    vendor_id: { in: vendorIds },
    deleted_at: null,
    is_active: true,
    is_available: true,
    vendor: { is_open: true, status: "APPROVED", deleted_at: null },
  };
  if (options.categoryId) where.category_id = options.categoryId;
  if (options.q) {
    where.OR = [
      { name: { contains: options.q, mode: "insensitive" } },
      { tag: { contains: options.q, mode: "insensitive" } },
      { description: { contains: options.q, mode: "insensitive" } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.product.findMany({
      where,
      select: baseSelect,
      orderBy: [
        { is_featured: "desc" },
        { rating: "desc" },
        { created_at: "desc" },
      ],
      skip: options.skip ?? 0,
      take: options.take ?? 50,
    }),
    prisma.product.count({ where }),
  ]);
  return { rows: rows.map(mapRow), total };
}

export async function listProductsForHomepage(
  options: {
    perPage?: number;
    productsPerVendor?: number;
    vendorIsOpen?: boolean;
    city?: string;
    lat?: number;
    lng?: number;
  } = {}
): Promise<{ rows: ProductRow[]; total: number }> {
  const perPage = options.perPage ?? 100;
  const productsPerVendor = options.productsPerVendor ?? 10;
  const vendorIsOpen = options.vendorIsOpen !== false;
  const hasCoords = hasValidCoordinates(options.lat, options.lng);

  // First, get all eligible vendors with their sponsored status
  const vendorWhere: Prisma.VendorProfileWhereInput = {
    status: "APPROVED",
    deleted_at: null,
  };
  if (options.city && !hasCoords) {
    vendorWhere.city = { contains: options.city, mode: "insensitive" };
  }
  if (hasCoords) {
    const custLat = Number(options.lat);
    const custLng = Number(options.lng);
    const maxRadius = Math.max(DEFAULT_DELIVERY_RADIUS_KM, await getMaxApprovedRadiusKm());
    const bounds = boundingBox(custLat, custLng, maxRadius);
    vendorWhere.OR = [
      {
        latitude: { not: null, gte: bounds.minLat, lte: bounds.maxLat },
        longitude: { not: null, gte: bounds.minLng, lte: bounds.maxLng },
      },
      { roaming: true },
    ];
  }
  if (vendorIsOpen) {
    vendorWhere.is_open = true;
  }

  const vendorSelect = {
    id: true,
    is_sponsored: true,
    business_name: true,
    city: true,
    latitude: true,
    longitude: true,
    delivery_radius_km: true,
    roaming: true,
    is_open: true,
    auto_schedule_enabled: true,
    store_schedule: true,
    manual_override_status: true,
    manual_override_until: true,
  } as const;

  let vendors = await prisma.vendorProfile.findMany({
    where: vendorWhere,
    select: vendorSelect,
    orderBy: [{ is_sponsored: "desc" }, { business_name: "asc" }],
  });

  if (hasCoords) {
    const withRoaming = await attachFreshRoamingLocations(vendors as any);
    vendors = withRoaming.filter((v: any) => {
      const coords = resolveVendorCoordinates(v);
      if (!hasValidCoordinates(coords.latitude, coords.longitude)) return false;
      return evaluateVendorCoverage({
        customerLat: options.lat,
        customerLng: options.lng,
        customerCity: options.city,
        vendorLat: coords.latitude,
        vendorLng: coords.longitude,
        vendorCity: v.city,
        deliveryRadiusKm: v.delivery_radius_km,
      }).isCovered;
    }) as any;
  }

  if (vendorIsOpen) {
    vendors = vendors.filter((v) => calculateStoreAvailability(v).isOpen);
  }

  if (vendors.length === 0 && vendorIsOpen) {
    delete vendorWhere.is_open;
    vendors = await prisma.vendorProfile.findMany({
      where: vendorWhere,
      select: vendorSelect,
      orderBy: [{ is_sponsored: "desc" }, { business_name: "asc" }],
    });
    if (hasCoords) {
      const withRoaming = await attachFreshRoamingLocations(vendors as any);
      vendors = withRoaming.filter((v: any) => {
        const coords = resolveVendorCoordinates(v);
        if (!hasValidCoordinates(coords.latitude, coords.longitude)) return false;
        return evaluateVendorCoverage({
          customerLat: options.lat,
          customerLng: options.lng,
          customerCity: options.city,
          vendorLat: coords.latitude,
          vendorLng: coords.longitude,
          vendorCity: v.city,
          deliveryRadiusKm: v.delivery_radius_km,
        }).isCovered;
      }) as any;
    }
  }

  if (vendors.length === 0) {
    return { rows: [], total: 0 };
  }

  // Fetch products per vendor using a round-robin approach to ensure diversity across all vendors
  const vendorProductLists: ProductRow[][] = [];
  let totalCount = 0;

  for (const vendor of vendors) {
    const vendorProducts = await prisma.product.findMany({
      where: {
        vendor_id: vendor.id,
        deleted_at: null,
        is_active: true,
        is_available: true,
      },
      select: baseSelect,
      orderBy: [
        { is_featured: "desc" },
        { rating: "desc" },
        { created_at: "desc" },
      ],
      take: productsPerVendor,
    });
    if (vendorProducts.length > 0) {
      vendorProductLists.push(vendorProducts.map(mapRow));
      totalCount += vendorProducts.length;
    }
  }

  // Interleave products round-robin across vendors so every store gets fair representation
  const interleavedProducts: ProductRow[] = [];
  let maxProducts = 0;
  for (const list of vendorProductLists) {
    if (list.length > maxProducts) maxProducts = list.length;
  }

  for (let i = 0; i < maxProducts; i++) {
    for (const list of vendorProductLists) {
      if (i < list.length && list[i]) {
        interleavedProducts.push(list[i]!);
      }
    }
  }

  const rows = interleavedProducts.slice(0, perPage);

  return { rows, total: totalCount };
}

export async function createProduct(data: {
  vendor_id: string;
  category_id: string;
  subcategory_id?: string | null;
  vendor_custom_category_id?: string | null;
  name: string;
  slug: string;
  description?: string | null;
  price: number;
  mrp: number;
  tax_rate?: number;
  unit: string;
  variants?: Array<{ unit: string; price: number; mrp?: number | null }> | null;
  tag?: string | null;
  is_active?: boolean;
  is_featured?: boolean;
  is_vegetarian?: boolean | null;
  stock?: number;
  total_stock?: number;
  is_available?: boolean;
}): Promise<ProductRow> {
  const stock = data.stock ?? 0;
  const row = await prisma.product.create({
    data: {
      vendor_id: data.vendor_id,
      category_id: data.category_id,
      subcategory_id: data.subcategory_id ?? null,
      vendor_custom_category_id: data.vendor_custom_category_id ?? null,
      name: data.name,
      slug: data.slug,
      description: data.description ?? null,
      price: data.price,
      mrp: data.mrp,
      tax_rate: data.tax_rate ?? 0,
      unit: data.unit,
      variants: (data.variants ?? null) as Prisma.InputJsonValue | undefined,
      tag: data.tag ?? null,
      is_active: data.is_active ?? true,
      is_featured: data.is_featured ?? false,
      is_vegetarian: data.is_vegetarian ?? null,
      stock,
      total_stock: data.total_stock ?? stock,
      is_available: data.is_available ?? true,
    },
    select: baseSelect,
  });
  return mapRow(row);
}

export async function updateProduct(
  id: string,
  data: Prisma.ProductUncheckedUpdateInput,
  db: DbClient = prisma,
): Promise<ProductRow> {
  const row = await db.product.update({
    where: { id },
    data,
    select: baseSelect,
  });
  return mapRow(row);
}

export async function softDelete(id: string): Promise<void> {
  await prisma.product.update({
    where: { id },
    data: { deleted_at: new Date(), is_active: false, is_available: false },
  });
}

export async function addImage(
  productId: string,
  image: { url: string; alt_text?: string | null; is_primary?: boolean },
) {
  const count = await prisma.productImage.count({
    where: { product_id: productId },
  });
  const isPrimary = image.is_primary ?? count === 0;
  return prisma.productImage.create({
    data: {
      product_id: productId,
      url: image.url,
      alt_text: image.alt_text ?? null,
      sort_order: count,
      is_primary: isPrimary,
    },
  });
}

export async function removeImage(
  productId: string,
  imageId: string,
): Promise<boolean> {
  const deleted = await prisma.productImage.deleteMany({
    where: { id: imageId, product_id: productId },
  });
  return deleted.count > 0;
}

export async function setPrimaryImage(
  productId: string,
  imageId: string,
): Promise<boolean> {
  const image = await prisma.productImage.findFirst({
    where: { id: imageId, product_id: productId },
    select: { id: true },
  });
  if (!image) {
    return false;
  }
  await prisma.$transaction([
    prisma.productImage.updateMany({
      where: { product_id: productId, is_primary: true },
      data: { is_primary: false },
    }),
    prisma.productImage.update({
      where: { id: imageId },
      data: { is_primary: true },
    }),
  ]);
  return true;
}

export async function listImages(productId: string) {
  return prisma.productImage.findMany({
    where: { product_id: productId },
    orderBy: { sort_order: "asc" },
  });
}

function buildOrderBy(sort?: string): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case "price_asc":
      return [{ price: "asc" }, { name: "asc" }];
    case "price_desc":
      return [{ price: "desc" }, { name: "asc" }];
    case "name_asc":
      return [{ name: "asc" }, { created_at: "desc" }];
    case "name_desc":
      return [{ name: "desc" }, { created_at: "desc" }];
    case "rating":
      return [{ rating: "desc" }, { review_count: "desc" }];
    case "newest":
      return [{ created_at: "desc" }];
    case "popularity":
      return [{ review_count: "desc" }, { rating: "desc" }];
    default:
      return [
        { vendor: { is_sponsored: "desc" } },
        { is_featured: "desc" },
        { rating: "desc" },
        { created_at: "desc" },
      ];
  }
}
