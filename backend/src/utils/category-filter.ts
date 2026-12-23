import type { Prisma } from "@prisma/client";

import prisma from "../database/prisma";
import { ApiError } from "../utils/ApiError";
import { HttpStatus } from "../utils/httpStatus";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeCategoryToken(value?: string | null): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export interface CategoryFilterInfo {
  empty: boolean;
  categoryIds: string[];
  tokens: string[];
}

/**
 * Resolves the target category IDs (the category itself + active children)
 * and normalized name/slug tokens for legacy unlinked vendors.
 * Returns `null` when Prisma category model is unavailable (e.g. unit-test mocks).
 */
export async function resolveCategoryInfo(categoryId: string): Promise<CategoryFilterInfo | null> {
  const categoryModel = (
    prisma as unknown as { category?: { findFirst?: (args: unknown) => Promise<unknown> } }
  )?.category;
  if (!categoryModel || typeof categoryModel.findFirst !== "function") {
    return null;
  }

  const category = (await categoryModel.findFirst({
    where: { id: categoryId, deleted_at: null },
    select: {
      id: true,
      name: true,
      slug: true,
      children: {
        where: { deleted_at: null, is_active: true },
        select: { id: true, name: true, slug: true },
      },
    },
  })) as {
    id: string;
    name: string;
    slug: string;
    children?: Array<{ id: string; name: string; slug: string }>;
  } | null;

  if (!category) {
    return { empty: true, categoryIds: [], tokens: [] };
  }

  const categoryIds: string[] = [category.id];
  const seenTokens = new Set<string>();
  const tokens: string[] = [];
  const pushToken = (val?: string | null) => {
    const trimmed = (val ?? "").trim();
    if (!trimmed) return;
    const key = normalizeCategoryToken(trimmed);
    if (!seenTokens.has(key)) {
      seenTokens.add(key);
      tokens.push(trimmed);
    }
  };

  pushToken(category.name);
  pushToken(category.slug);
  for (const child of category.children ?? []) {
    categoryIds.push(child.id);
    pushToken(child.name);
    pushToken(child.slug);
  }

  return { empty: false, categoryIds, tokens };
}

/**
 * Legacy-compatible wrapper returning only the token list.
 */
export async function resolveCategoryMatchTokens(categoryId: string): Promise<string[] | null> {
  const info = await resolveCategoryInfo(categoryId);
  if (!info) return null;
  return info.empty ? [] : info.tokens;
}

/**
 * Resolves a vendor's category assignment (`category_id` FK + canonical `category` string).
 * - If `category_id` is explicitly `null`, clears both `category_id` and `category`.
 * - If `category_id` is a UUID, validates it exists and syncs `category` to its `name`.
 * - If `category` string is given, matches uniquely by normalized `name` or `slug`
 *   without guessing on ambiguity.
 */
export async function resolveVendorCategoryAssignment(input: {
  category_id?: string | null;
  category?: string | null;
}): Promise<{ category_id: string | null; category: string | null }> {
  const categoryModel = (
    prisma as unknown as {
      category?: {
        findFirst?: (args: unknown) => Promise<unknown>;
        findMany?: (args: unknown) => Promise<unknown>;
      };
    }
  )?.category;

  if (input.category_id === null) {
    return { category_id: null, category: null };
  }

  if (input.category_id !== undefined) {
    if (!categoryModel || typeof categoryModel.findFirst !== "function") {
      return { category_id: input.category_id, category: input.category?.trim() || null };
    }
    const found = (await categoryModel.findFirst({
      where: { id: input.category_id, deleted_at: null },
      select: { id: true, name: true },
    })) as { id: string; name: string } | null;

    if (!found) {
      throw new ApiError(HttpStatus.BAD_REQUEST, "Marketplace category does not exist.", {
        code: "INVALID_CATEGORY",
      });
    }
    return { category_id: found.id, category: found.name };
  }

  const trimmed = (input.category ?? "").trim();
  if (!trimmed) {
    return { category_id: null, category: null };
  }

  if (!categoryModel || typeof categoryModel.findMany !== "function") {
    return { category_id: null, category: trimmed };
  }

  const allCats = (await categoryModel.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true, slug: true },
  })) as Array<{ id: string; name: string; slug: string }>;

  if (UUID_RE.test(trimmed)) {
    const byId = allCats.find((c) => c.id === trimmed);
    if (byId) {
      return { category_id: byId.id, category: byId.name };
    }
  }

  const normInput = normalizeCategoryToken(trimmed);
  const matches = allCats.filter(
    (c) =>
      normalizeCategoryToken(c.name) === normInput ||
      normalizeCategoryToken(c.slug) === normInput
  );

  if (matches.length === 1) {
    return { category_id: matches[0]!.id, category: matches[0]!.name };
  }
  if (matches.length > 1) {
    throw new ApiError(
      HttpStatus.BAD_REQUEST,
      "Marketplace category name is ambiguous. Please select a category by ID.",
      { code: "AMBIGUOUS_CATEGORY" }
    );
  }

  return { category_id: null, category: trimmed };
}

/**
 * Resolves a vendor-submitted or admin-submitted category string/ID/slug to the
 * canonical marketplace `Category.name` when a matching active category exists.
 */
export async function resolveCanonicalCategoryName(
  rawCategory?: string | null
): Promise<string | null> {
  const result = await resolveVendorCategoryAssignment({ category: rawCategory });
  return result.category;
}

/**
 * Builds a `VendorProfileWhereInput` matching vendors by authoritative `category_id`
 * OR (when `category_id` is null on legacy rows) exact normalized `category` string.
 */
export function vendorCategoryFilter(
  categoryIds: string[],
  tokens: string[]
): Prisma.VendorProfileWhereInput {
  const branches: Prisma.VendorProfileWhereInput[] = [];
  if (categoryIds.length > 0) {
    branches.push({ category_id: { in: categoryIds } });
  }
  if (tokens.length > 0) {
    branches.push({
      category_id: null,
      OR: tokens.map((token) => ({
        category: { equals: token, mode: "insensitive" },
      })),
    });
  }
  if (branches.length === 1) {
    return branches[0]!;
  }
  return { OR: branches };
}

/**
 * Builds a `VendorProfileWhereInput` matching any of the given category
 * tokens using case-insensitive exact equality (used when only tokens are known).
 */
export function vendorCategoryEqualsFilter(tokens: string[]): Prisma.VendorProfileWhereInput {
  return {
    OR: tokens.map((token) => ({
      category: { equals: token, mode: "insensitive" },
    })),
  };
}

/**
 * Removes duplicate rows by `id` while preserving the original ordering.
 */
export function dedupeById<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const row of rows) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    unique.push(row);
  }
  return unique;
}
