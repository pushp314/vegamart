import prisma from "../src/database/prisma";

function normalizeLabel(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export interface BackfillReport {
  totalVendors: number;
  alreadyLinked: number;
  newlyMatched: Array<{ vendorId: string; businessName: string; rawCategory: string | null; categoryId: string; categoryName: string }>;
  unmatched: Array<{ vendorId: string; businessName: string; rawCategory: string | null; status: string }>;
  ambiguous: Array<{ vendorId: string; businessName: string; rawCategory: string | null; candidateNames: string[] }>;
}

export async function backfillVendorCategories(dryRun = false): Promise<BackfillReport> {
  const [categories, vendors] = await Promise.all([
    prisma.category.findMany({
      where: { deleted_at: null },
      select: { id: true, name: true, slug: true },
    }),
    prisma.vendorProfile.findMany({
      where: { deleted_at: null },
      select: { id: true, business_name: true, category: true, category_id: true, status: true },
      orderBy: { created_at: "asc" },
    }),
  ]);

  const report: BackfillReport = {
    totalVendors: vendors.length,
    alreadyLinked: 0,
    newlyMatched: [],
    unmatched: [],
    ambiguous: [],
  };

  for (const v of vendors) {
    if (v.category_id) {
      report.alreadyLinked += 1;
      continue;
    }

    const norm = normalizeLabel(v.category);
    if (!norm) {
      report.unmatched.push({
        vendorId: v.id,
        businessName: v.business_name,
        rawCategory: v.category,
        status: v.status,
      });
      continue;
    }

    const matches = categories.filter(
      (c) => normalizeLabel(c.name) === norm || normalizeLabel(c.slug) === norm
    );

    if (matches.length === 1) {
      const cat = matches[0]!;
      if (!dryRun) {
        await prisma.vendorProfile.update({
          where: { id: v.id },
          data: { category_id: cat.id, category: cat.name },
        });
      }
      report.newlyMatched.push({
        vendorId: v.id,
        businessName: v.business_name,
        rawCategory: v.category,
        categoryId: cat.id,
        categoryName: cat.name,
      });
    } else if (matches.length > 1) {
      report.ambiguous.push({
        vendorId: v.id,
        businessName: v.business_name,
        rawCategory: v.category,
        candidateNames: matches.map((m) => m.name),
      });
    } else {
      report.unmatched.push({
        vendorId: v.id,
        businessName: v.business_name,
        rawCategory: v.category,
        status: v.status,
      });
    }
  }

  return report;
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run");
  backfillVendorCategories(dryRun)
    .then((report) => {
      console.log(JSON.stringify({ dryRun, ...report }, null, 2));
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
