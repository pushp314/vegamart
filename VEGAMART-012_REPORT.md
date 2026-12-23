# VEGAMART-012 — Product Editing & Category Integrity Report

## 1. Root Cause Analysis

### 1.1 Product Editing `"Malformed query."` (`400 PRISMA_VALIDATION_ERROR`)
- **Frontend submission (`gali-connect-main/src/routes/vendor.products.tsx`):**
  When saving an edited product via `PATCH /api/v1/products/:product_id`, `saveProductMutation` submits both `category_id` (scalar UUID) and `vendor_custom_category_id` (`string | null`, including `null` when clearing/leaving empty a storefront custom category).
- **Backend mixed Prisma input (`backend/src/services/product.service.ts` + `backend/src/repositories/product.repository.ts`):**
  - `productRepo.updateProduct` previously typed `data` as `Prisma.ProductUpdateInput` (checked update input).
  - `productService.update` built `const data: Record<string, unknown> = {}` mixing scalar foreign keys (`data.category_id = ...`, `data.subcategory_id = ...`) with nested relation mutations (`data.vendor_custom_category = { disconnect: true }` or `{ connect: { id: ... } }`) and bypassed TypeScript with `productRepo.updateProduct(product.id, data as never)`.
  - At runtime, Prisma forbids combining unchecked scalar foreign keys (`category_id`, `subcategory_id`) with checked nested relation operators (`vendor_custom_category`) in the same update payload, throwing `PrismaClientValidationError` (`Unknown argument category_id. Did you mean subcategory_id?`), which `backend/src/middlewares/error-handler.ts` mapped to HTTP `400` `PRISMA_VALIDATION_ERROR: "Malformed query."`.
- **Verified Reproduction (before fix, against real `gali_connect_test` PostgreSQL DB):**
  Calling `productService.update(uid, prodId, { category_id: catId, vendor_custom_category_id: null }, req)` and `{ category_id: catId, vendor_custom_category_id: customCatId }` both threw `PrismaClientValidationError` -> HTTP `400 {"success":false,"error":{"code":"PRISMA_VALIDATION_ERROR","message":"Malformed query."}}`.

### 1.2 Non-Atomic Inventory Updates on Product Edit
- Previously, `productService.update` executed `upsertInventory(...)` with `.catch(() => {})` **before** `productRepo.updateProduct(...)` and outside any database transaction.
- Consequently, whenever `updateProduct` failed (such as with `"Malformed query."` or a DB constraint error), `inventory_items.quantity` had already been mutated while `products.stock` remained unchanged, and inventory errors were silently swallowed.

### 1.3 Misclassified Products Under `Vegetables` (e.g., *Honey Chilli Potato*, *Pesto Pasta*, *Mushroom Fried Rice*)
1. **Vendor Add Product Default Fallback (`gali-connect-main/src/routes/vendor.products.tsx`):**
   `handleOpenAdd` previously matched only `vendor?.category` string (ignoring `vendor?.category_id` and `vendor?.vendor_category?.id`) and fell back to `categoriesList[0]?.id` (typically `Fruits & Vegetables` / `Vegetables`). Any vendor whose free-text category differed slightly or was `null` had newly created dishes silently pre-selected under the first category (`Vegetables`), and once saved wrongly, attempting to fix it via Edit failed with `"Malformed query."`.
2. **Marketplace Browsing (`vendor_category_id`) vs Product Category (`Product.category_id`):**
   - Marketplace category product listings (`gali-connect-main/src/routes/categories.$categorySlug.tsx`, `gali-connect-main/src/routes/products.tsx`) pass `vendor_category_id` to `GET /products`. The backend resolves `vendor_category_id` against `VendorProfile.category_id` (and legacy `VendorProfile.category` when `category_id` is `null`). Thus, if a vendor's `VendorProfile` is classified under `Vegetables`, every product of that vendor appears under the `Vegetables` marketplace view regardless of `Product.category_id`.
   - Meanwhile, `gali-connect-main/src/routes/products.$productId.tsx` renders the category badge and queries related products by `Product.category_id` (scoped to `vendor_id` inside personal storefronts), while vendor storefronts (`gali-connect-main/src/routes/vendors.$vendorId.tsx`) and vendor product dashboard filter by `vendor_custom_category_id`.

---

## 2. Category Field Audit (`category_id`, `vendor_category_id`, `vendor_custom_category_id`)

| Field / Query Param | Scope | Source Model / Relation | Where Used |
|---|---|---|---|
| `category_id` | Product taxonomy & product details | `Product.category_id -> Category.id` | Product creation/editing (`POST /products`, `PATCH /products/:product_id`), product details badge & related products (`/products/$productId`), vendor product table filter, vendor CSV bulk import (`vendor.service.ts`), coupon `applies_to_category_ids`, vendor directory `GET /vendors?category_id=...` (`VendorProfile.category_id`) |
| `vendor_category_id` | Marketplace browsing by store category | Query param on `GET /products` filtering `Product.vendor` (`VendorProfile.category_id` / legacy `VendorProfile.category`) | Category browse view (`categories.$categorySlug.tsx` Products tab), public `/products` route (`products.tsx`) |
| `vendor_custom_category_id` | Vendor-specific storefront organization | `Product.vendor_custom_category_id -> VendorCustomCategory.id` | Vendor dashboard custom category management, vendor product add/edit modal, vendor public shopfront (`vendors.$vendorId.tsx`) & `/store/:vendorSlug` filtering via `GET /products?vendor_id=...&vendor_custom_category_id=...` |

---

## 3. Changes Implemented

### Backend
- [inventory.repository.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/repositories/inventory.repository.ts): Added optional `db: DbClient = prisma` parameter to `findByProductId` and `upsertInventory` so reads/upserts participate in Prisma transactions.
- [product.repository.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/repositories/product.repository.ts): Added `DbClient = PrismaClient | Prisma.TransactionClient`, added optional `db: DbClient = prisma` to `findById`, and changed `updateProduct` `data` parameter type from `Prisma.ProductUpdateInput` to `Prisma.ProductUncheckedUpdateInput` with optional `db: DbClient = prisma`.
- [product.service.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/src/services/product.service.ts):
  - Replaced `data: Record<string, unknown>` and `as never` in `productService.update` with strongly typed `const data: Prisma.ProductUncheckedUpdateInput = {}`.
  - Updated `vendor_custom_category_id` via scalar assignment (`data.vendor_custom_category_id = input.vendor_custom_category_id`) after verifying ownership via `vendorCustomCategoryService.assertOwnedCategory` for non-null values.
  - Added `subcategory_id` existence validation when non-null.
  - Guarded `mrp` (`Prisma` non-null `Decimal`) so omitting `mrp` preserves existing `product.mrp`, and passing `null` falls back safely to `input.price ?? product.price`.
  - Wrapped `findByProductId`, `upsertInventory`, `productRepo.updateProduct`, and fallback `productRepo.findById` in `prisma.$transaction(async (tx) => ...)` without swallowing inventory errors, guaranteeing atomic rollback if product update fails.
  - Invalidates `vendor` cache namespace on `vendor_custom_category_id` or `is_active` updates in addition to `product` cache invalidation.
- [reconcile-product-categories.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/scripts/reconcile-product-categories.ts): Created read-only (`DRY_RUN_READ_ONLY`) audit script scanning active products for both content-vs-category mismatches and vendor-vs-product category mismatches without modifying any records.
- Unit & Integration Tests:
  - [product.service.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/unit/product.service.test.ts) & [stock-inventory-lifecycle.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/unit/stock-inventory-lifecycle.test.ts): Updated `$transaction` mock and transactional repository assertions.
  - [vegamart012-product-edit.test.ts](file:///Users/pushp/Desktop/pushp/vegamart/backend/tests/integration/vegamart012-product-edit.test.ts): Added real-PostgreSQL (`gali_connect_test`) integration tests for all required VEGAMART-012 scenarios.

### Frontend
- [vendor.products.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/routes/vendor.products.tsx):
  - Updated `handleOpenAdd` to match `vendor.category_id` and `vendor.vendor_category?.id` before name lookup (`vendor.vendor_category?.name || vendor.category`), and default to `""` (`Select Category`) rather than `categoriesList[0]?.id` when unmatched.
  - Updated `saveProductMutation` `variants` payload so removing all existing variants during an edit sends `[]` instead of `undefined`, while leaving untouched products intact.

---

## 4. Dry-Run Product Category Reconciliation Report (`gali_connect` Local Dev DB)

Executed `npx tsx scripts/reconcile-product-categories.ts` (read-only; zero database writes).
Summary: `totalActiveProducts = 8`, `alignedCount = 2`, `unambiguousProposed = 1`, `ambiguousManualReview = 5`.
Note: Production dish examples mentioned in issue report (*Honey Chilli Potato*, *Pesto Pasta*, *Mushroom Fried Rice*) do not exist in the local `gali_connect` development database, so the dry-run script encodes rules for prepared restaurant dishes as well as electronics, produce, and dairy heuristics for use against staging/production snapshots.

### Unambiguous Proposed (`1`)
- **Alooo** (`c4bf54bb-0c58-4884-9e62-44985f5483b6`) — Vendor: *Fresh Gali Mart Indiranagar* (`Fruits & Vegetables`), Current `Product.category_id`: `Dairy 1` -> Proposed: `Fruits & Vegetables` (`9f78b5ed-95fe-42d3-b88e-5dcd626887f8`).

### Ambiguous — Manual Review Required (`5`, Not Overwritten)
1. **Farm Eggs** (`Green Grocers`): `Product.category_id` = `Dairy & Eggs`, `Vendor.category` = `Fruits & Vegetables`. Multi-category grocery store item; changing `Product.category_id` to `Fruits & Vegetables` would be wrong, and candidate dairy categories (`Dairy & Eggs`, `Dairy 1`) are multiple.
2. **Whole Wheat Bread** (`Green Grocers`): `Product.category_id` = `Bakery & Snacks`, `Vendor.category` = `Fruits & Vegetables`. Multi-category grocery store item; `Product.category_id` is accurate for a bakery item inside a produce shop.
3. **Google Pixel 8 Pro**, **iPhone 15 Pro Max**, **Samsung Galaxy S24 Ultra** (*Subbamma's Veg Cart*): `Product.category_id` = `Electronics`, while vendor has `VendorProfile.category_id = null` and legacy `VendorProfile.category = "Vegetables"`. Because marketplace category filtering inspects vendor category, electronics appear under `Vegetables` until vendor category assignment is manually corrected.

---

## 5. Verification & Test Results

- **VEGAMART-012 Targeted Integration & Unit Suites (`gali_connect_test`):**
  `npx jest tests/integration/vegamart012-product-edit.test.ts tests/unit/product.service.test.ts tests/unit/stock-inventory-lifecycle.test.ts --verbose`
  - **Passed:** 3/3 suites, 17/17 tests (`0` failed, `0` skipped), covering:
    - Editing existing product with `category_id` and `vendor_custom_category_id: null`
    - Assigning and changing `vendor_custom_category_id` alongside `category_id` and `subcategory_id`
    - Removing `vendor_custom_category_id` (`null`) independently without `"Malformed query."`
    - Updating `variants` and `stock` atomically (`InventoryItem.quantity = stock + reserved`), preserving `id`, `slug`, `mrp`, `description`, and `images`
    - Rejecting cross-vendor `vendor_custom_category_id` (`403`) leaving product untouched
    - Atomic DB transaction rollback of `InventoryItem` when `productRepo.updateProduct` fails mid-transaction
- **Full Backend Test Suite:**
  `npm test -- --silent` -> **78/78 test suites passed, 769/769 tests passed**.
- **Backend Typecheck & Build:**
  `npm run typecheck && npm run build` -> passed (exit code `0`).
- **Frontend Typecheck & Production Build:**
  `npx tsc --noEmit && npm run build` -> passed (exit code `0`).
- **Changed-File Lint Checks:**
  - Backend ESLint on modified/new files: `0` errors, `9` pre-existing `no-explicit-any` warnings.
  - Frontend ESLint on `src/routes/vendor.products.tsx`: file has 295 pre-existing errors (`@typescript-eslint/no-explicit-any` and file-wide Prettier formatting); our edited lines were formatted to Prettier conventions.
