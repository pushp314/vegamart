import prisma from "../database/prisma";

export interface VendorSocialLinkRow {
  id: string;
  vendor_id: string;
  platform: string;
  icon: string | null;
  label: string | null;
  url: string;
  is_active: boolean;
  sort_order: number;
  created_at: Date;
  updated_at: Date;
}

export async function listByVendor(
  vendorId: string,
  options: { activeOnly?: boolean } = {},
): Promise<VendorSocialLinkRow[]> {
  return prisma.vendorSocialLink.findMany({
    where: {
      vendor_id: vendorId,
      ...(options.activeOnly ? { is_active: true } : {}),
    },
    orderBy: [{ sort_order: "asc" }, { created_at: "asc" }],
  });
}

export async function findById(id: string): Promise<VendorSocialLinkRow | null> {
  return prisma.vendorSocialLink.findUnique({ where: { id } });
}

export async function getNextSortOrder(vendorId: string): Promise<number> {
  const agg = await prisma.vendorSocialLink.aggregate({
    where: { vendor_id: vendorId },
    _max: { sort_order: true },
  });
  return (agg._max.sort_order ?? -1) + 1;
}

export async function createSocialLink(data: {
  vendor_id: string;
  platform: string;
  icon?: string | null;
  label?: string | null;
  url: string;
  is_active?: boolean;
  sort_order?: number;
}): Promise<VendorSocialLinkRow> {
  return prisma.vendorSocialLink.create({
    data: {
      vendor_id: data.vendor_id,
      platform: data.platform,
      icon: data.icon ?? null,
      label: data.label ?? null,
      url: data.url,
      is_active: data.is_active ?? true,
      sort_order: data.sort_order ?? 0,
    },
  });
}

export async function updateSocialLink(
  id: string,
  data: {
    platform?: string;
    icon?: string | null;
    label?: string | null;
    url?: string;
    is_active?: boolean;
    sort_order?: number;
  },
): Promise<VendorSocialLinkRow> {
  return prisma.vendorSocialLink.update({
    where: { id },
    data,
  });
}

export async function reorderSocialLinks(
  vendorId: string,
  orderedIds: string[],
): Promise<VendorSocialLinkRow[]> {
  await prisma.$transaction(
    orderedIds.map((id, idx) =>
      prisma.vendorSocialLink.updateMany({
        where: { id, vendor_id: vendorId },
        data: { sort_order: idx },
      }),
    ),
  );
  return listByVendor(vendorId);
}

export async function deleteSocialLink(id: string): Promise<void> {
  await prisma.vendorSocialLink.delete({ where: { id } });
}
