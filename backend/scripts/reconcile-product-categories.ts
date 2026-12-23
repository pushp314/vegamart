import prisma from "../src/database/prisma";

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

interface HeuristicRule {
  label: string;
  productNamePattern: RegExp;
  expectedCategoryHints: string[];
  disallowedCurrentHints: string[];
}

const HEURISTIC_RULES: HeuristicRule[] = [
  {
    label: "Prepared dish / restaurant item",
    productNamePattern:
      /\b(honey\s*chilli\s*potato|chilli\s*potato|pesto\s*pasta|pasta|fried\s*rice|noodles|hakka|manchurian|momos|biryani|burger|pizza|sandwich|roll|wrap|thali|curry|paneer\s*tikka|dosa|idli|samosa|chowmein)\b/i,
    expectedCategoryHints: ["fast food", "restaurant", "prepared", "snacks", "cafe", "meals", "food"],
    disallowedCurrentHints: ["vegetable", "fruit", "dairy", "grocery", "electronics"],
  },
  {
    label: "Consumer electronics",
    productNamePattern: /\b(iphone|samsung|galaxy|pixel|charger|earbuds|headphone|laptop|phone|tablet)\b/i,
    expectedCategoryHints: ["electronics", "mobile", "gadgets"],
    disallowedCurrentHints: ["vegetable", "fruit", "dairy", "food", "bakery"],
  },
  {
    label: "Produce / vegetable item",
    productNamePattern: /\b(aloo+|potato|tomato|onion|pyaz|palak|spinach|carrot|bhindi|okra|cabbage|cauliflower|brinjal)\b/i,
    expectedCategoryHints: ["vegetable", "fruit", "produce"],
    disallowedCurrentHints: ["dairy", "electronics", "bakery"],
  },
  {
    label: "Dairy / eggs item",
    productNamePattern: /\b(milk|paneer|curd|dahi|butter|cheese|ghee|egg|eggs)\b/i,
    expectedCategoryHints: ["dairy", "eggs"],
    disallowedCurrentHints: ["vegetable", "electronics"],
  },
];

export interface ReconciliationFinding {
  productId: string;
  productName: string;
  vendorId: string;
  vendorName: string;
  vendorCategoryId: string | null;
  vendorCategoryName: string | null;
  productCategoryId: string;
  productCategoryName: string;
  customCategoryName: string | null;
  reason: string;
  classification: "UNAMBIGUOUS_PROPOSED" | "AMBIGUOUS_MANUAL_REVIEW";
  proposedCategoryId: string | null;
  proposedCategoryName: string | null;
  candidateCategories: string[];
}

export interface ProductCategoryReconciliationReport {
  mode: "DRY_RUN_READ_ONLY";
  generatedAt: string;
  totalActiveProducts: number;
  alignedCount: number;
  unambiguousProposed: ReconciliationFinding[];
  ambiguousManualReview: ReconciliationFinding[];
}

function matchesHint(categoryName: string, hints: string[]): boolean {
  const norm = normalize(categoryName);
  return hints.some((h) => norm.includes(h));
}

export async function runProductCategoryReconciliation(): Promise<ProductCategoryReconciliationReport> {
  const [categories, products] = await Promise.all([
    prisma.category.findMany({
      where: { deleted_at: null, is_active: true },
      select: { id: true, name: true, slug: true, parent_id: true },
      orderBy: { name: "asc" },
    }),
    prisma.product.findMany({
      where: { deleted_at: null },
      select: {
        id: true,
        name: true,
        category_id: true,
        subcategory_id: true,
        vendor_custom_category_id: true,
        category: { select: { id: true, name: true } },
        vendor_custom_category: { select: { id: true, name: true } },
        vendor: {
          select: {
            id: true,
            business_name: true,
            category_id: true,
            category: true,
            vendor_category: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ vendor: { business_name: "asc" } }, { name: "asc" }],
    }),
  ]);

  const unambiguousProposed: ReconciliationFinding[] = [];
  const ambiguousManualReview: ReconciliationFinding[] = [];
  let alignedCount = 0;

  for (const product of products) {
    const prodCatName = product.category.name;
    const vendorCatId = product.vendor.category_id;
    const vendorCatName =
      product.vendor.vendor_category?.name ?? product.vendor.category ?? null;

    // 1. Check keyword/domain mismatch on EITHER product.category OR vendor.category
    // (e.g., Honey Chilli Potato / Pesto Pasta / Mushroom Fried Rice under Vegetables,
    //  or electronics sold by a vendor whose marketplace category is "Vegetables")
    const matchedRule = HEURISTIC_RULES.find((rule) => {
      if (!rule.productNamePattern.test(product.name)) return false;
      const prodDisallowed =
        matchesHint(prodCatName, rule.disallowedCurrentHints) &&
        !matchesHint(prodCatName, rule.expectedCategoryHints);
      const vendorDisallowed =
        Boolean(vendorCatName) &&
        matchesHint(vendorCatName!, rule.disallowedCurrentHints) &&
        !matchesHint(vendorCatName!, rule.expectedCategoryHints);
      return prodDisallowed || vendorDisallowed;
    });

    // Exclude "Honey Chilli Potato" / "Chilli Potato" from triggering raw "potato" produce rule
    const effectiveRule =
      matchedRule?.label === "Produce / vegetable item" &&
      /\b(honey\s*chilli\s*potato|chilli\s*potato|french\s*fries|aloo\s*tikki|aloo\s*paratha)\b/i.test(
        product.name,
      )
        ? undefined
        : matchedRule;

    // 2. Check cross-axis mismatch where vendor marketplace category differs from product.category_id
    const vendorVsProductMismatch =
      vendorCatId !== null && vendorCatId !== product.category_id;

    if (!effectiveRule && !vendorVsProductMismatch) {
      alignedCount += 1;
      continue;
    }

    const candidates = effectiveRule
      ? categories.filter((c) =>
          matchesHint(c.name, effectiveRule.expectedCategoryHints),
        )
      : [];

    const reasons: string[] = [];
    const prodViolatesRule = Boolean(
      effectiveRule &&
        matchesHint(prodCatName, effectiveRule.disallowedCurrentHints) &&
        !matchesHint(prodCatName, effectiveRule.expectedCategoryHints),
    );
    const vendorConflictsWithRule = Boolean(
      effectiveRule &&
        vendorCatName &&
        matchesHint(vendorCatName, effectiveRule.disallowedCurrentHints) &&
        !matchesHint(vendorCatName, effectiveRule.expectedCategoryHints),
    );

    if (effectiveRule && prodViolatesRule) {
      reasons.push(
        `${effectiveRule.label} "${product.name}" is assigned to product category "${prodCatName}"`,
      );
    }
    if (vendorConflictsWithRule && vendorCatName) {
      reasons.push(
        `${effectiveRule!.label} "${product.name}" belongs to vendor "${product.vendor.business_name}" whose marketplace category is "${vendorCatName}"`,
      );
    }
    if (vendorVsProductMismatch) {
      reasons.push(
        `Product category "${prodCatName}" differs from vendor marketplace category "${vendorCatName ?? vendorCatId}"`,
      );
    }

    // Propose UNAMBIGUOUS ONLY when a content heuristic caught a clear product.category_id mistake
    // with exactly one matching target Category AND no conflicting vendor category.
    // Never auto-propose overwriting a valid distinct product category (like Farm Eggs -> Fruits & Vegetables)
    // solely because the vendor operates a multi-category store.
    const isUnambiguous = Boolean(
      effectiveRule &&
        prodViolatesRule &&
        candidates.length === 1 &&
        !vendorConflictsWithRule &&
        (!vendorCatId || vendorCatId === candidates[0]!.id),
    );

    const finding: ReconciliationFinding = {
      productId: product.id,
      productName: product.name,
      vendorId: product.vendor.id,
      vendorName: product.vendor.business_name,
      vendorCategoryId: vendorCatId,
      vendorCategoryName: vendorCatName,
      productCategoryId: product.category_id,
      productCategoryName: prodCatName,
      customCategoryName: product.vendor_custom_category?.name ?? null,
      reason: reasons.join("; "),
      classification: isUnambiguous
        ? "UNAMBIGUOUS_PROPOSED"
        : "AMBIGUOUS_MANUAL_REVIEW",
      proposedCategoryId: isUnambiguous ? candidates[0]!.id : null,
      proposedCategoryName: isUnambiguous ? candidates[0]!.name : null,
      candidateCategories: candidates.map((c) => c.name),
    };

    if (isUnambiguous) {
      unambiguousProposed.push(finding);
    } else {
      ambiguousManualReview.push(finding);
    }
  }

  return {
    mode: "DRY_RUN_READ_ONLY",
    generatedAt: new Date().toISOString(),
    totalActiveProducts: products.length,
    alignedCount,
    unambiguousProposed,
    ambiguousManualReview,
  };
}

if (require.main === module) {
  runProductCategoryReconciliation()
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error("Dry-run product category reconciliation failed:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
