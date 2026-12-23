import * as productRepo from "../repositories/product.repository";
import * as vendorRepo from "../repositories/vendor.repository";
import {
  boundingBox,
  DEFAULT_DELIVERY_RADIUS_KM,
  evaluateVendorCoverage,
  hasValidCoordinates,
  resolveVendorCoordinates,
} from "../utils/geo";

const MAX_RESULTS = 50;

function getPlanBoost(vendor?: { membership_tier?: string | null; is_sponsored?: boolean | null; sponsored_until?: Date | string | null; sponsored_priority?: number | null }): number {
  if (!vendor) return 0;
  if (vendor.is_sponsored) {
    if (!vendor.sponsored_until || new Date(vendor.sponsored_until) > new Date()) {
      const priorityBonus = (vendor.sponsored_priority || 0) * 10;
      return -100 - priorityBonus; // Absolute top priority, ordered by sponsored_priority score
    }
  }
  switch (vendor.membership_tier) {
    case "business": return -2;
    case "premium": return -1;
    case "smart": return -0.5;
    default: return 0;
  }
}

function rankProduct(query: string, product: { name: string; description: string | null; tag: string | null; vendor?: any }): number {
  const q = query.toLowerCase();
  const name = product.name.toLowerCase();
  const description = product.description?.toLowerCase() ?? "";
  const tag = product.tag?.toLowerCase() ?? "";
  
  const boost = getPlanBoost(product.vendor);

  let baseRank = 5;
  if (name === q) baseRank = 0;
  else if (name.startsWith(q)) baseRank = 1;
  else if (name.includes(q)) baseRank = 2;
  else if (tag.includes(q)) baseRank = 3;
  else if (description.includes(q)) baseRank = 4;

  return baseRank + boost;
}

function rankVendor(query: string, vendor: { business_name: string; description: string | null; city: string; membership_tier?: string | null; is_sponsored?: boolean | null }): number {
  const q = query.toLowerCase();
  const name = vendor.business_name.toLowerCase();
  const description = vendor.description?.toLowerCase() ?? "";
  const city = vendor.city.toLowerCase();

  const boost = getPlanBoost(vendor);

  let baseRank = 5;
  if (name === q) baseRank = 0;
  else if (name.startsWith(q)) baseRank = 1;
  else if (name.includes(q)) baseRank = 2;
  else if (city.includes(q)) baseRank = 3;
  else if (description.includes(q)) baseRank = 4;

  return baseRank + boost;
}

export const searchService = {
  async search(
    query: string,
    type: "products" | "vendors" | "all" = "all",
    page = 1,
    perPage = 20,
    city?: string,
    coords?: { lat?: number; lng?: number }
  ) {
    const limit = Math.min(perPage, MAX_RESULTS);
    const skip = (page - 1) * limit;
    const q = query.trim();
    const lat = coords?.lat;
    const lng = coords?.lng;

    if (type === "products") {
      const { rows, total } = await productRepo.listProducts({ q, city, lat, lng }, skip, limit);
      rows.sort((a, b) => rankProduct(q, a) - rankProduct(q, b));
      return { products: rows, vendors: [], total, page, perPage: limit };
    }

    if (type === "vendors") {
      const { rows, total } = await vendorRepo.listVendors({ q, city, lat, lng }, skip, limit);
      rows.sort((a, b) => rankVendor(q, a) - rankVendor(q, b));
      return { products: [], vendors: rows, total, page, perPage: limit };
    }

    const [productResult, vendorResult] = await Promise.all([
      productRepo.listProducts({ q, city, lat, lng }, skip, limit),
      vendorRepo.listVendors({ q, city, lat, lng }, skip, limit),
    ]);

    const products = productResult.rows
      .sort((a, b) => rankProduct(q, a) - rankProduct(q, b))
      .slice(0, limit);
    const vendors = vendorResult.rows
      .sort((a, b) => rankVendor(q, a) - rankVendor(q, b))
      .slice(0, limit);

    return {
      products,
      vendors,
      total: productResult.total + vendorResult.total,
      page,
      perPage: limit,
    };
  },

  async autocomplete(query: string, limit = 8): Promise<Array<{ type: "product" | "vendor"; id: string; name: string; slug: string }>> {
    const q = query.trim();
    const cap = Math.min(limit, 20);
    const take = Math.max(cap, 1);

    const [products, vendors] = await Promise.all([
      productRepo.listProducts({ q }, 0, take),
      vendorRepo.listVendors({ q }, 0, take),
    ]);

    const productSuggestions = products.rows
      .sort((a, b) => rankProduct(q, a) - rankProduct(q, b))
      .map((p) => ({ type: "product" as const, id: p.id, name: p.name, slug: p.slug }));

    const vendorSuggestions = vendors.rows
      .sort((a, b) => rankVendor(q, a) - rankVendor(q, b))
      .map((v) => ({ type: "vendor" as const, id: v.id, name: v.business_name, slug: v.slug }));

    return [...productSuggestions, ...vendorSuggestions].slice(0, cap);
  },

  async nearbyProducts(input: {
    lat: number;
    lng: number;
    radiusKm?: number;
    categoryId?: string;
    q?: string;
    page?: number;
    perPage?: number;
  }): Promise<{
    items: Array<{
      product: productRepo.ProductRow;
      vendor: { id: string; business_name: string; slug: string };
      distance_km: number;
      estimated_delivery_minutes: number;
    }>;
    total: number;
    page: number;
    perPage: number;
  }> {
    const rawMaxApproved =
      typeof vendorRepo.getMaxApprovedRadiusKm === "function"
        ? await vendorRepo.getMaxApprovedRadiusKm()
        : DEFAULT_DELIVERY_RADIUS_KM;
    const maxApproved = Math.max(DEFAULT_DELIVERY_RADIUS_KM, rawMaxApproved);
    const explicitRadius =
      input.radiusKm !== undefined && Number.isFinite(input.radiusKm) && input.radiusKm > 0
        ? input.radiusKm
        : undefined;
    const bboxRadius = explicitRadius ? Math.max(explicitRadius, maxApproved) : maxApproved;
    const page = Math.max(1, input.page ?? 1);
    const perPage = Math.min(100, Math.max(1, input.perPage ?? 20));

    const bounds = boundingBox(input.lat, input.lng, bboxRadius);
    const vendors = await vendorRepo.listWithinBoundingBox(bounds, true);

    const covered: Array<{ vendor: vendorRepo.VendorRow; distance_km: number }> = [];
    for (const vendor of vendors) {
      const coords = resolveVendorCoordinates(vendor as any);
      if (!hasValidCoordinates(coords.latitude, coords.longitude)) continue;
      const coverage = evaluateVendorCoverage({
        customerLat: input.lat,
        customerLng: input.lng,
        vendorLat: coords.latitude,
        vendorLng: coords.longitude,
        vendorCity: vendor.city,
        deliveryRadiusKm: vendor.delivery_radius_km,
      });
      if (!coverage.isCovered || coverage.distanceKm === null) continue;
      if (explicitRadius !== undefined && coverage.distanceKm > explicitRadius + 1e-6) continue;
      covered.push({ vendor, distance_km: coverage.distanceKm });
    }

    const vendorIds = covered.map((c) => c.vendor.id);
    const { rows, total } = await productRepo.listByVendorIds(vendorIds, {
      categoryId: input.categoryId,
      q: input.q,
      take: MAX_RESULTS,
    });

    const vendorById = new Map(covered.map((c) => [c.vendor.id, c]));
    const items = rows.map((product) => {
      const entry = vendorById.get(product.vendor_id)!;
      return {
        product,
        vendor: {
          id: entry.vendor.id,
          business_name: entry.vendor.business_name,
          slug: entry.vendor.slug,
        },
        distance_km: entry.distance_km,
        estimated_delivery_minutes: estimateDeliveryMinutes(entry.distance_km),
      };
    });

    const start = (page - 1) * perPage;
    return { items: items.slice(start, start + perPage), total, page, perPage };
  },
};

function estimateDeliveryMinutes(distanceKm: number): number {
  return Math.max(15, Math.round(15 + distanceKm * 2));
}
