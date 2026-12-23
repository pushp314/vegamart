# VEGAMART_PENDING_FIXES — Open Bugs & Gaps from Independent Audit (`VEGAMART-019`)

**Note:** Per `VEGAMART-019` read-only audit rules, **none of the fixes below were applied during the audit.** Fix and re-verify before promoting to staging/production.

---

## `BUG-001` — Infinite `302` ↔ `307` Redirect Loop on Enabled Personal Storefronts

- **Requirement:** `VEGAMART-013` / `VEGAMART-007` (`PST-05`, blocks `PST-08` & `SOC-06`)
- **Severity:** **CRITICAL (P0 Release Blocker)**
- **Observed Evidence:**
  - `GET /store/redir-store-r019618f92` → `302 Location: http://127.0.0.1:13001/store/redir-store-r019618f92/`
  - `GET /store/redir-store-r019618f92/` → `307 Location: /store/redir-store-r019618f92`
  - Playwright Chromium fails with `net::ERR_TOO_MANY_REDIRECTS`.
- **Verified Root Cause:**
  - [server.ts](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/server.ts#L273-L295) manually redirects bare `/store/:slug` to `/store/:slug/` (`302`) to match the manifest scope.
  - [router.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/router.tsx) uses TanStack Router's default `trailingSlash: "never"`, which strips trailing slashes (`307`).
- **Affected Files:**
  - `gali-connect-main/src/server.ts`
  - `gali-connect-main/src/router.tsx`
  - `backend/src/utils/vendor-manifest.ts`
- **Recommended Fix:**
  - Remove the `302` redirect in `server.ts` OR configure `trailingSlash: "preserve"` in `router.tsx` (prefer **`trailingSlash: "preserve"`** in `router.tsx` so `/store/:slug/` stays canonically at `/store/:slug/` matching manifest `start_url` and `scope` — and ensure `vite dev` / Nitro SSR both agree without emitting `307`!). Verify with `curl -i` on both `/store/:slug` and `/store/:slug/`.
- **Acceptance Criteria:**
  - Opening `/store/:slug/` and `/store/:slug` returns `200` (at most one single redirect, zero loop) in both `vite dev` and production Nitro SSR.
  - Playwright verifies Store A, Store B, reload persistence, social icons, and disabled standalone screen cleanly.
- **Estimated Effort:** 1–2 hours (incl. SSR + Playwright re-test)

---

## `BUG-002` — Vendor Storefront Displays `"0 items available"` on Fast Loads

- **Requirement:** `VEGAMART-015` / `VEGAMART-007` (`PRD-07`)
- **Severity:** **CRITICAL (P0/P1 Release Blocker)**
- **Reproduction Steps:**
  1. Seed an approved vendor (`Alpha Kitchen`) with 2 active products (`Crispy Burger`, `Mango Shake`).
  2. Open `/vendors/<vendorId>` against a fast local/cached API (`< 300 ms` response).
  3. Wait `> 300 ms`.
- **Actual Behavior:** Page displays **`"0 items available"` / `"No products available"`** (captured in `03-vendor-a-public.png`) while `Shop by Category` shows `Drinks` and `Starters`.
- **Verified Root Cause:**
  - [vendors.$vendorId.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/routes/vendors.$vendorId.tsx#L234-L241):
    ```ts
    useEffect(() => {
      const timer = setTimeout(() => {
        setDebouncedSearch(searchQuery.trim());
        setPage(1);
        setAllProducts([]);
      }, 300);
      return () => clearTimeout(timer);
    }, [searchQuery]);
    ```
  - On mount, `searchQuery` is `""`. The API resolves in `< 300 ms` and sets `allProducts = [Crispy Burger, Mango Shake]`. At `t = 300 ms`, the initial timer fires unconditionally and resets `allProducts` to `[]`. Because neither `fetchedProducts` nor `page` changes afterward, the sync effect never restores `allProducts`.
- **Affected Files:** `gali-connect-main/src/routes/vendors.$vendorId.tsx`
- **Recommended Fix:**
  - Only reset `page`/`allProducts` when `nextTrimmed !== debouncedSearch` (or compare against a `prevSearchRef`), or derive `page === 1` items directly from `fetchedProducts` rather than duplicating into mutable `allProducts` state.
- **Acceptance Criteria:**
  - Opening `/vendors/<vendorId>` and `/store/:slug/` on fast (`< 50 ms`) and slow (`> 500 ms`) API responses consistently displays all active vendor products.
  - Typing and clearing search still resets pagination to page 1 cleanly.
- **Estimated Effort:** 1 hour

---

## `BUG-003` — `/search` Page Missing Category & Budget Filter Components

- **Requirement:** `VEGAMART-015` (`FLT-03`)
- **Severity:** **High**
- **Reproduction Steps:** Navigate to `/search?q=rice`. Only raw search text results appear; no `VisualCategoryFilter`, `BudgetFilter`, or `ActiveFilterSummary` controls exist.
- **Root Cause:** `VEGAMART-015` integrated the new filter components into `index.tsx`, `products.tsx`, `categories.$categorySlug.tsx`, and `vendors.$vendorId.tsx`, omitting `search.tsx`.
- **Affected Files:** `gali-connect-main/src/routes/search.tsx`
- **Recommended Fix:** Wire `VisualCategoryFilter`, `BudgetFilter`, and `ActiveFilterSummary` into `search.tsx`, forwarding `vendor_category_id` and `max_price` alongside `q` and `lat`/`lng`, and include all filters in TanStack Query keys.
- **Acceptance Criteria:** Simultaneous keyword + category + budget filtering works on `/search` with accurate totals and clear-filters action.
- **Estimated Effort:** 2–3 hours

---

## `BUG-004` — Vendor Account Visiting Another Store's `/store/:slug/orders` Sees Seller Orders

- **Requirement:** `VEGAMART-007` (`PST-07`)
- **Severity:** **Medium**
- **Root Cause:** [orders.tsx](file:///Users/pushp/Desktop/pushp/vegamart/gali-connect-main/src/routes/orders.tsx#L148-L153) evaluates `role === "vendor" ? "/vendors/orders"` **before** `storefront?.vendor?.id ? "/orders?vendor_id=..."`.
- **Affected Files:** `gali-connect-main/src/routes/orders.tsx`
- **Recommended Fix:** Prioritize `storefront?.vendor?.id` ahead of `role === "vendor"`.
- **Acceptance Criteria:** Any logged-in user (including vendor accounts) opening `/store/:slug/orders` sees only customer orders placed with that storefront's `vendor.id`.
- **Estimated Effort:** 30 minutes

---

## `BUG-005` — Stale City-Exclusion Copy Remaining in UI

- **Requirement:** `VEGAMART-018` (`GEO-08`)
- **Severity:** **Low**
- **Affected Files:**
  - `gali-connect-main/src/routes/cart.tsx:94` (*"...outside your delivery zone or in a different city."*)
  - `gali-connect-main/src/routes/vendors.index.tsx:401` (*"Shops in other cities or outside delivery radius are kept separate..."*)
- **Recommended Fix:** Update messages to state radial coverage (*"outside the store's delivery radius"*).
- **Estimated Effort:** 15 minutes

---

## `BUG-006` — Mobile & Dark-Mode Polish Issues

- **Requirement:** `VEGAMART-015` / `VEGAMART-013` (`DES-03`)
- **Severity:** **Low**
- **Affected Files:**
  - `gali-connect-main/src/routes/categories.$categorySlug.tsx:271` (hardcoded `bg-white` on `<aside>` + external Unsplash `"All"` image)
  - `gali-connect-main/src/routes/vendors.$vendorId.tsx` (`"Download Store"` wraps onto 2 lines and `"Multi-Store Ordering w..."` truncates at `390px` width in `03-vendor-a-public.png`)
- **Recommended Fix:** Replace `bg-white` with `bg-card`, use theme icon for `"All"`, tighten CTA padding / `whitespace-nowrap` on `"Download Store"` and badge copy.
- **Estimated Effort:** 1 hour

---

## `BUG-007` — Category Page Pagination & Product Details WS Cache Key Mismatch

- **Requirement:** `VEGAMART-018` (`FLT-05`), Product Details real-time stock (`PRD-06`)
- **Severity:** **Low**
- **Affected Files:**
  - `gali-connect-main/src/routes/categories.$categorySlug.tsx:46` (add `activeAddress?.latitude, activeAddress?.longitude` to `setProductsPage(1)` dependency array)
  - `gali-connect-main/src/routes/products.$productId.tsx:120` (pass 3rd key element `storefront?.vendor?.id ?? "marketplace"` into `queryClient.setQueryData`)
- **Estimated Effort:** 30 minutes

---

## `BUG-008` — Pre-Existing Upstream Production Dependency Advisories

- **Requirement:** Security (`SEC-04`)
- **Severity:** **High (Assess Before Public Launch)**
- **Affected Modules:**
  - Frontend (`15` advisories, `7 critical`): `@tanstack/react-start` / `@tanstack/start-server-core` / `seroval` (reflected XSS & deserialization), `zod < 4.6.6`, Windows dev `vite`.
  - Backend (`26` advisories, `2 critical`): `proxy-addr` (IP spoofing via IPv4-mapped IPv6 trust subnet), `multer`, `ws`, `body-parser`, `compression`, `nodemailer`, `zod < 4.6.6`, Windows-only `cross-spawn`.
- **Recommended Fix:** Execute an isolated patch/upgrade sprint with full regression & SSR verification; do not run blind `npm audit fix --force`.
- **Estimated Effort:** 1–2 days

---

## `DATA-001` — Legacy Unmatched/Ambiguous Categories (`gali_connect` Dev DB) & Scope Confirmations

- **Requirement:** `CAT-02`, `CAT-03`, `SOC-05`, `PRV-03`, `DES-01`
- **Severity:** **Medium (Manual Client/Admin Action)**
- **Details:**
  - `11/14` dev vendors have unmatched legacy text categories (`Vegetables`, `Fruits`, `Ice Cream`, `Snacks`); `Subbamma's Veg Cart` carries 3 electronics SKUs under legacy `"Vegetables"`; `Alooo` sits in `Dairy 1` instead of `Fruits & Vegetables`.
  - Client confirmation needed on: (a) email contact `mailto:` vs full Gmail OAuth (`SOC-05`), (b) live WebSocket rider tracking vs `Requirement.md` v1.1 manual-ETA notes (`PRV-03`), (c) original filter reference design image (`DES-01`).
- **Estimated Effort:** Client review + manual Admin reassignment
