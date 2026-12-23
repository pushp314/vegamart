import prisma from "../database/prisma";

export interface VendorCustomCategoryRow {
  id: string;
  vendor_id: string;
  name: string;
  image_url: string | null;
  created_at: Date;
  updated_at: Date;
  product_count: number;
}

function mapRow(row: {
  id: string;
  vendor_id: string;
  name: string;
  image_url: string | null;
  created_at: Date;
  updated_at: Date;
  _count?: { products: number };
}): VendorCustomCategoryRow {
  return {
    id: row.id,
    vendor_id: row.vendor_id,
    name: row.name,
    image_url: row.image_url,
    created_at: row.created_at,
    updated_at: row.updated_at,
    product_count: row._count?.products ?? 0,
  };
}

export async function listByVendor(
  vendorId: string,
  options: { activeProductsOnly?: boolean } = {},
): Promise<VendorCustomCategoryRow[]> {
  const rows = await prisma.vendorCustomCategory.findMany({
    where: { vendor_id: vendorId },
    orderBy: [{ created_at: "asc" }, { name: "asc" }],
    include: {
      _count: {
        select: {
          products: options.activeProductsOnly
            ? { where: { deleted_at: null, is_active: true, is_available: true } }
            : { where: { deleted_at: null } },
        },
      },
    },
  });
  return rows.map(mapRow);
}

export async function findById(id: string): Promise<VendorCustomCategoryRow | null> {
  const row = await prisma.vendorCustomCategory.findUnique({
    where: { id },
    include: {
      _count: { select: { products: { where: { deleted_at: null } } } },
    },
  });
  return row ? mapRow(row) : null;
}

export async function findByVendorAndName(
  vendorId: string,
  name: string,
  exceptId?: string,
): Promise<VendorCustomCategoryRow | null> {
  const row = await prisma.vendorCustomCategory.findFirst({
    where: {
      vendor_id: vendorId,
      name: { equals: name, mode: "insensitive" },
      ...(exceptId ? { NOT: { id: exceptId } } : {}),
    },
  });
  return row ? mapRow(row) : null;
}

export async function createCustomCategory(data: {
  vendor_id: string;
  name: string;
  image_url?: string | null;
}): Promise<VendorCustomCategoryRow> {
  const row = await prisma.vendorCustomCategory.create({
    data: {
      vendor_id: data.vendor_id,
      name: data.name,
      image_url: data.image_url ?? null,
    },
    include: {
      _count: { select: { products: { where: { deleted_at: null } } } },
    },
  });
  return mapRow(row);
}

export async function updateCustomCategory(
  id: string,
  data: { name?: string; image_url?: string | null },
): Promise<VendorCustomCategoryRow> {
  const row = await prisma.vendorCustomCategory.update({
    where: { id },
    data,
    include: {
      _count: { select: { products: { where: { deleted_at: null } } } },
    },
  });
  return mapRow(row);
}

export async function deleteCustomCategorySafe(id: string, vendorId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.product.updateMany({
      where: { vendor_id: vendorId, vendor_custom_category_id: id },
      data: { vendor_custom_category_id: null },
    });
    await tx.vendorCustomCategory.delete({
      where: { id },
    });
  });
}
