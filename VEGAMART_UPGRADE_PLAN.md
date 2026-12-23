# VegaMart — Production Architecture Audit & Upgrade Plan

> **Audit Scope:** Read-only inspection of the existing VegaMart production codebase (`backend/` and `gali-connect-main/`). No new features or code changes were implemented during this audit.

---

## 1. Frontend & Backend Architecture

### 1.1 Backend (`backend/`)
- **Runtime & Framework:** Node.js (`>=20.0.0`), Express 4 (`^4.21.2`), TypeScript (`^5.7.3`).
- **Entrypoints:**
  - `backend/src/server.ts` — Creates `http.Server`, initializes WebSockets (`initRealtime`), connects PostgreSQL via Prisma (`connectDatabase`), starts cron jobs (`startJobs`), and registers graceful `SIGTERM`/`SIGINT` shutdown.
  - `backend/src/app.ts` — Express pipeline: `trust proxy`, `securityHeaders` (Helmet + custom headers), `requestId`, `metricsMiddleware`, `ipAbuseGuard`, `corsMiddleware`, `compression`, `express.json` (preserving `rawBody` for webhook verification), `cookieParser`, `httpLogger`, static `public/`, Swagger UI (`/api/v1/docs`), `checkMaintenanceMode`, and `v1Routes` mounted at `/api/v1`.
- **Layered Structure:**
  - `routes/v1/*.routes.ts` (31 route modules aggregated in `backend/src/routes/v1/index.ts`, including `integration.routes.ts` for frontend-compatible aliases)
  - `controllers/*.controller.ts` & `modules/*/*.controller.ts`
  - `services/*.service.ts` & `modules/tracking/`, `modules/maintenance/`
  - `repositories/*.repository.ts` (Prisma data access)
  - `validators/*.validators.ts` (Zod schemas)
  - `middlewares/*.ts` (`auth.middleware.ts`, `rbac.middleware.ts`, `subscription.middleware.ts`, `validate.ts`, `rate-limit.middleware.ts`, `upload.middleware.ts`, `security.ts`, `cors.ts`, `error-handler.ts`)
  - `realtime/realtime.ts` — Native `ws` WebSocket server on `/api/v1` with rooms (`roaming`, `shop:<vendorId>`, `vendor:<vendorId>`, `order:<orderId>`, `tracking:order:<orderId>`) and single-use realtime ticket / JWT auth.
  - `jobs/scheduler.ts` & `jobs/job-tasks.ts` — `node-cron` (`Asia/Kolkata`) for OTP/token cleanup, coupon/membership expiration, reminders, daily sales reports, escrow release, and automated vendor/delivery payouts.
  - `storage/r2.client.ts` — Cloudflare R2 via `@aws-sdk/client-s3` (with placeholder fallback in non-production, strict error in production).
  - `payments/razorpay.gateway.ts` — Razorpay order, payment verification, capture, refund, and webhook signature verification.
  - `database/prisma.ts`, `database/redis.ts`, `database/cache.ts`, `database/cache-memory.ts` — PostgreSQL + Redis cache/rate-limit store with in-memory fallback.
- **Key Backend Dependencies:** `@prisma/client`, `express`, `zod`, `bcryptjs`, `jsonwebtoken`, `ioredis`, `rate-limit-redis`, `express-rate-limit`, `helmet`, `multer`, `@aws-sdk/client-s3`, `ws`, `node-cron`, `nodemailer`, `pdfkit`, `exceljs`, `csv-parse`, `winston`, `swagger-jsdoc`.

### 1.2 Frontend (`gali-connect-main/`)
- **Framework & Build:** React 19 (`^19.2.0`), TypeScript (`^5.8.3`), Vite (`^8.0.16`), TanStack Start (`@tanstack/react-start`) + Nitro (`3.0.260603-beta`), TanStack Router (file-based routes in `src/routes/`), TanStack Query (`@tanstack/react-query`), Tailwind CSS v4 (`@tailwindcss/vite`), Radix UI + shadcn-style primitives (`src/components/ui/`), Framer Motion, Recharts, Lucide icons, Sonner toasts.
- **Entrypoints & Shell:**
  - `gali-connect-main/vite.config.ts` — Uses `@lovable.dev/vite-tanstack-config` with `tanstackStart: { server: { entry: "server" } }`.
  - `gali-connect-main/src/server.ts` & `src/start.ts` — SSR fetch entry and request error middleware.
  - `gali-connect-main/src/router.tsx` — Creates TanStack Router with `QueryClient` context.
  - `gali-connect-main/src/routes/__root.tsx` — Root document shell, SEO/OG/JSON-LD metadata, PWA manifest link, service worker registration (`registerServiceWorker()`), `QueryClientProvider`, `AuthProvider`, `GlobalNotificationAlertProvider`, `CartProvider`, `WishlistProvider`, `SplashScreen`, `NetworkIndicator`, `MaintenanceWatcher`, `Navbar`, `InstallAppBanner`, `CustomerLocationPromptModal`, `BottomNav`.
- **API & Realtime Client:**
  - `gali-connect-main/src/lib/api.ts` — Typed `ApiClient` auto-resolving `API_BASE_URL` (`https://api.vegamart.in/api/v1` on `vegamart.in`, `VITE_API_BASE_URL`, or `http://localhost:8081/api/v1` / LAN IP) and `WS_BASE_URL`, Bearer token injection, automatic refresh-token rotation on `401`, and `formatErrorMessage`.
- **Key Frontend Dependencies:** `@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/react-query`, `leaflet`, `react-leaflet`, `embla-carousel-react`, `recharts`, `framer-motion`, `react-hook-form`, `@hookform/resolvers`, `zod`, `qrcode.react`, `date-fns`, `sonner`.

---

## 2. Database Schema & Relationships

Defined in `backend/prisma/schema.prisma` (PostgreSQL, UUID primary keys, `snake_case` columns, soft deletes via `deleted_at`, `Decimal(10,2)` money fields, `Float` `lat`/`lng`).

### 2.1 Core Models & Relations
- **Identity & RBAC:**
  - `User` (`users`) → belongs to `Role` (`roles`), has optional `VendorProfile`, `DeliveryProfile`, `Cart`, and `Address[]`, `RefreshToken[]`, `Session[]`, `OtpVerification[]`, `PasswordResetToken[]`, `Notification[]`, `Order[]`, `MasterOrder[]`, `WishlistItem[]`, `Review[]`, `VendorReview[]`, `CustomerFavorite[]`, `VendorFollower[]`, `UserSubscription[]`, `KycRecord[]`, `SupportTicket[]`, `AuditLog[]`, `RecentlyViewed[]`, `NearbySearchHistory[]`, `CheckoutIdempotency[]`.
  - `Role` ↔ `Permission` via `RolePermission` (`role_permissions`).
- **Marketplace & Discovery:**
  - `Category` (`categories`) — Self-referential `parent_id` hierarchy (`CategoryHierarchy`), `slug`, `icon`, `color`, `image_url`, `sort_order`, `is_active`, `is_featured`, `commission_rate`, and `products` (`Product[]`).
  - `VendorProfile` (`vendor_profiles`) — 1:1 with `User`, belongs optionally to `VendorMembershipPlan`. Stores `business_name`, `slug`, `category` (free-text string, **not** a FK to `Category`), `logo_url`, `banner_url`, `banner_urls[]`, `address`, `city`, `state`, `pincode`, `latitude`/`longitude`, `delivery_radius_km`, `min_order`, `delivery_fee`, `advance_payment_percentage`, `free_delivery_min_order`, `provides_delivery`, `delivery_options[]`, `delivery_configs` (Json), `estimated_delivery_time`, `tax_rate`, `is_open`, `auto_schedule_enabled`, `store_schedule` (Json), `manual_override_status`, `manual_override_until`, `roaming`, `status` (`VendorStatus`), bank/UPI/Razorpay payout fields, `rating`, `review_count`.
  - `VendorDailyLocation` (`vendor_daily_locations`, unique `[vendor_id, broadcast_date]`) and `VendorLocationHistory` (`vendor_location_history`) for roaming carts.
  - `Broadcast` (`broadcasts`), `CustomerFavorite`, `VendorFollower`, `UserSubscription`, `NearbySearchHistory`.
- **Catalog & Inventory:**
  - `Product` (`products`) — Belongs to `VendorProfile` (`vendor_id`) and `Category` (`category_id`), plus optional `subcategory_id` (UUID scalar without FK relation). Unique `[vendor_id, slug]`. Holds `price`, `mrp`, `tax_rate`, `unit`, `variants` (Json), `tag`, `is_active`, `is_featured`, `is_vegetarian`, `stock`, `total_stock`, `is_available`, `rating`, `review_count`.
  - `ProductImage` (`product_images`) — Belongs to `Product` (`url`, `alt_text`, `sort_order`, `is_primary`).
  - `InventoryItem` (`inventory_items`) — 1:1 per `product_id` (`quantity`, `reserved`, `low_stock_threshold`).
  - `Rating` (`ratings`) — 1:1 per `product_id` summary table (`average_rating`, `total_count`, `sum_rating`, `distribution`).
  - `Review` (`reviews`) — Product reviews (`user_id`, `product_id`, `order_id`, `rating`, `title`, `comment`, `images`).
  - `VendorReview` (`vendor_reviews`) — Store reviews (`vendor_id`, `user_id`, `order_id`, `rating`, `title`, `comment`, `images[]`).
- **Cart, Checkout, Orders & Delivery:**
  - `Cart` (`carts`) → `CartItem[]` (`cart_items`, unique `[cart_id, product_id, selected_unit]`).
  - `Address` (`addresses`) — Includes `latitude`, `longitude`, `map_url`, `exact_location`, `is_default`.
  - `MasterOrder` (`master_orders`) — Multi-store parent order (`user_id`, `delivery_partner_id`, `address_id`, `status`: `MasterOrderStatus`, `total_amount`, `delivery_fee`, `tax`, `platform_fee`, `additional_charges` Json, `payment_method`, `payment_status`).
  - `Order` (`orders`) — Sub-order / single-vendor order (`master_order_id`, `user_id`, `vendor_id`, `delivery_partner_id`, `address_id`, `coupon_id`, `status`: `OrderStatus`, `items_subtotal`, `delivery_fee`, `discount`, `tax`, `total`, `otp_code`, `otp_expires_at`, `otp_attempts`, `idempotency_key`), with `OrderItem[]`, `OrderEvent[]`, `DeliveryTracking`, `CouponUsage`, `Payment`, `Transaction[]`, `VendorEarning[]`, `DeliveryEarning[]`, `Review[]`.
  - `CheckoutIdempotency` (`checkout_idempotencies`).
  - `DeliveryProfile` (`delivery_profiles`) — 1:1 with `User`, with `DeliveryEarning[]`, `DeliveryCashSettlement[]`, `PayoutRequest[]`.
- **Payments, Ledger, Subscriptions & Platform:**
  - `Payment`, `Transaction`, `VendorEarning`, `DeliveryEarning`, `PayoutRequest`, `DeliveryCashSettlement`, `Coupon`, `CouponUsage`.
  - `VendorMembershipPlan`, `VendorSubscription`, `SubscriptionHistory`, `SubscriptionPayment`, `Promotion`.
  - `StoreAnalytics`, `ProductAnalytics`, `CustomerAnalytics`, `DailyOrderCounter`.
  - `Setting`, `SystemSetting`, `MaintenanceAuditLog`, `AuditLog`, `Notification`, `SupportTicket`, `CmsBanner`, `Announcement`, `HeroSlide`, `VideoAd`, `Faq`, `TrackingCreditWallet`, `TrackingUsageLog`.

### 2.2 Database Migration State (Observed)
Running `npx prisma migrate status` in `backend/` reports **30 migrations**, with **1 unapplied migration** in the local `gali_connect` PostgreSQL database:
- `20261123114000_add_address_map_and_location` (adds `map_url` and `exact_location` to `addresses`).

---

## 3. Vendor Registration & Marketplace Categories

### 3.1 Vendor Registration
- **Frontend:** `gali-connect-main/src/routes/become-vendor.tsx`
  - Supports registering a new user (`POST /auth/register`) or upgrading an existing authenticated customer (`POST /vendors` via `createVendorSchema`), choosing `"Fixed Shop"` (`roaming: false`) or `"Street Cart"` (`roaming: true`), optional GPS reverse-geocoding (`GET /locations/reverse-geocode`), category dropdown populated from `GET /categories` (passing `category.name` as string), and refreshes the JWT session (`refreshSession()`) so the new `vendor` role takes effect immediately.
  - Also exposes a secondary alias `POST /vendors/register` in `backend/src/routes/v1/integration.routes.ts` (`integration.controller.ts` → `registerVendor`).
- **Backend:**
  - `POST /api/v1/vendors` (`vendor.routes.ts` → `vendor.controller.ts#createVendor` → `vendor.service.ts#create`).
  - Upgrades `customer` role to `vendor` role in `users`, generates unique `slug`, restores soft-deleted profile if previously deleted, creates `VendorProfile` in `PENDING` status (`is_open: false`).
  - Vendor KYC is submitted via `POST /vendors/me/kyc` (`vendor.routes.ts` & `VendorKYCForm` in `components/vendor/shared.tsx`), creating/updating `KycRecord` (`type: "vendor"`).
  - Admin reviews/approves via `POST /admin/vendors/:vendor_id/review` or `POST /vendors/:vendor_id/review`.

### 3.2 Marketplace Categories
- **Backend:**
  - `backend/src/routes/v1/category.routes.ts`, `category.controller.ts`, `category.service.ts`, `category.repository.ts`, `category.validators.ts`.
  - Endpoints: `GET /categories` (supports `page`, `per_page`, `include_inactive`, `tree=true`), `GET /categories/by-slug/:slug`, `GET /categories/:category_id`, plus admin CRUD `POST/PATCH/DELETE /categories`.
  - Cached in Redis/memory under `"category"` namespace (`CACHE_TTL_CATEGORY`, 600s).
  - `AdminCategories` (`gali-connect-main/src/components/admin/AdminCategories.tsx`, route `/admin/categories`) manages categories, subcategories (`parent_id`), images (`/uploads` with `folder: "categories"`), icons, and `commission_rate`.
- **Frontend Browse:**
  - `gali-connect-main/src/routes/categories.$categorySlug.tsx` renders a sidebar of subcategories (or sibling/top-level categories) and toggles between `vendors` and `products` views.

---

## 4. Product Creation & Product Image Management

### 4.1 Product Creation & Catalog Management
- **Backend:**
  - `backend/src/routes/v1/product.routes.ts`, `product.controller.ts`, `product.service.ts`, `product.repository.ts`, `product.validators.ts`.
  - `POST /products` (`authenticate`, `requireRole("vendor")`, `checkProductLimit` middleware, `createProductSchema`): requires `vendor.status === "APPROVED"`, validates `category_id` exists, enforces `membership_plan.product_limit` (`0`/negative = unlimited), generates unique per-vendor `slug`, creates `Product` and `InventoryItem`, invalidates `"product"` cache namespace, broadcasts `product_stock_update` over WebSocket, and writes `AuditLog`.
  - `PATCH /products/:product_id`, `DELETE /products/:product_id` (soft-deletes product and deletes R2 images), `GET /products/me`.
  - Bulk CSV upload: `POST /vendors/products/bulk-upload` (`multer` single file + `csv-parse/sync` in `vendor.service.ts`).
- **Frontend:**
  - `gali-connect-main/src/routes/vendor.products.tsx` (and `src/components/vendor/VendorProducts.tsx`) provides search, category filter, bulk selection (activate/deactivate/delete), bulk CSV upload, variant pricing (`variants[]`), `tax_rate`, `is_vegetarian`, `tag`, `stock`, and multi-image management.

### 4.2 Product Image & Media Management
- **Upload Pipeline:**
  - Client-side compression/sanitization in `gali-connect-main/src/lib/image-upload.ts` (`prepareImageForUpload` resizes to max `1600px`, targets `~1.5 MB`).
  - Uploads `FormData` (`file`, `folder`) to `POST /api/v1/uploads` (alias for `POST /api/v1/upload/image` in `upload.routes.ts`).
  - `upload.middleware.ts` buffers up to 50 MB in memory (`videoUpload` 200 MB); `upload.service.ts` validates magic bytes/MIME (`validateUpload`), sniffs dimensions (`MAX_IMAGE_DIMENSION`), uploads to Cloudflare R2 (`r2.client.ts`), and records an `AuditLog`.
  - `GET /products/gallery` returns previously uploaded product images for reuse.
- **Linking Images to Products:**
  - `POST /products/:product_id/images` (`addProductImages`, 1–10 images) adds `ProductImage` rows.
  - `PUT /products/:product_id/images/primary` (`setPrimaryProductImage`) sets `is_primary`.
  - `DELETE /products/:product_id/images/:image_id` (`removeProductImage`) deletes the DB row and removes the object from R2 via `extractKeyFromUrl` + `deleteObject`.

---

## 5. Vendor Details & Product Details Pages

### 5.1 Vendor Details Page
- **Route:** `gali-connect-main/src/routes/vendors.$vendorId.tsx` (`/vendors/$vendorId`, optional `?product=<id>` search param).
- **Behavior:**
  - SSR loader fetches `GET /vendors/:vendorId`; client subscribes to live WebSocket `WS_BASE_URL/shop/:vendorId/stream` for real-time `product_stock_update` events.
  - Displays Embla banner carousel (`banner_urls` / `banner_url`), store logo, open/closed/roaming badge computed from `store_availability` (`utils/store-schedule.ts`), rating pill (opens `ReviewModal`), distance & delivery radius check (`calculateDistance`, `citiesMatch`), `MultiStoreLiveBadge`, call CTA, `POST /users/me/subscriptions` ("Notify Me"), share button, `VendorMap` (fixed shop) or `VendorLocationCard` (roaming daily location), vendor-scoped product search, and paginated product grid (`GET /products?vendor_id=...&per_page=100`).

### 5.2 Product Details Page
- **Route:** `gali-connect-main/src/routes/products.$productId.tsx` (`/products/$productId`).
- **Behavior:**
  - SSR loader fetches `GET /products/:productId`; client subscribes to `WS_BASE_URL/shop/:vendor_id/stream` for live stock updates and records `POST /users/me/recently-viewed`.
  - Evaluates deliverability via `checkProductDeliverability(product, activeAddress)`.
  - Supports image gallery, variant selector (`product.variants`), quantity selector, wishlist toggle (`WishlistProvider`), Add to Cart, Buy Now (`/checkout`), Share (`navigator.share` / clipboard), delivery threshold info (`GET /settings/public`), `ReviewModal` trigger, and related products grid (`GET /products?category_id=...`).

---

## 6. Customer Authentication, Cart, Checkout & Orders

### 6.1 Customer Authentication
- **Backend (`auth.routes.ts`, `integration.routes.ts`, `auth.controller.ts`, `auth.service.ts`):**
  - Email/password register & login (`/auth/register`, `/auth/login`), OTP login (`/auth/login/otp`, `/auth/login/otp/send`, `/auth/login/otp/verify`, `/auth/otp/send`, `/auth/otp/verify`), Google OAuth (`/auth/google/url`, `/auth/google/callback`), guest session (`/auth/guest` returning `GUEST_USER_ID`), refresh token rotation (`/auth/refresh`), logout & logout-all, email verification, forgot/reset/change password.
  - Brute-force protection: `MAX_LOGIN_ATTEMPTS` (5) + `ACCOUNT_LOCK_MINUTES` (15) via `failed_login_attempts` & `locked_until` on `User`, plus session revocation tracking (`Session` table).
- **Frontend (`gali-connect-main/src/context/auth-context.tsx` & `src/lib/api.ts`):**
  - Stores `vegamart_access_token`, `vegamart_refresh_token`, and `vegamart_user` in `localStorage`.
  - Hydrates via `GET /users/me`; `ApiClient` auto-refreshes expired tokens once on `401` and broadcasts `vegamart:auth-session` event.
  - Routes: `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`, `/auth/callback`, `/vendor/login`, `/delivery/login`, `/admin/login`.

### 6.2 Cart
- **Architecture Split:**
  - **Backend (`cart.routes.ts`, `cart.service.ts`):** Persisted `Cart` & `CartItem` endpoints (`GET /cart`, `POST /cart/items`, `PATCH /cart/items/:item_id`, `DELETE /cart/items/:item_id`, `DELETE /cart`) gated by `requireRole("customer")` and `blockGuest`.
  - **Frontend (`gali-connect-main/src/context/cart-context.tsx` & `src/routes/cart.tsx`):** Stores cart items in `localStorage` (`vegamart_cart`), enforces single-store vs multi-store mode (`has_active_delivery_partners && platform.vegamart_delivery_enabled`), validates coupons (`POST /coupons/validate`), and calls `POST /checkout/preview` (for non-guest authenticated users) for authoritative totals.

### 6.3 Checkout & Payments
- **Backend (`checkout.routes.ts`, `payment.routes.ts`, `checkout.service.ts`, `payment.service.ts`, `razorpay.gateway.ts`):**
  - `POST /checkout/preview` — Authoritative calculation of `items_subtotal`, `delivery_fee`, `tax`, `discount`, `total`, per-vendor `delivery_configs`, and multi-store consolidation.
  - **COD / Direct Order:** `POST /checkout` (uses DB cart), `POST /orders` (`createOrderFromCartSchema`, uses client-submitted `items` with `selected_unit`), and `POST /checkout/create-order` alias. Creates `MasterOrder` (when multi-vendor or consolidated) + per-vendor `Order` rows, `OrderItem[]`, `OrderEvent[]`, `Payment`, and `CheckoutIdempotency`. Enforces delivery zone (`assertVendorDeliveryZone`: city match + haversine `delivery_radius_km`), store availability, inventory reservation, and vendor daily order limits.
  - **Online Payment (Razorpay):** `POST /payments/initiate-checkout` → creates Razorpay order without creating DB orders yet → `POST /payments/verify-and-create-order` verifies signature + fetches payment from Razorpay (`assertCapturedPayment`) before creating `MasterOrder`/`Order`. Also supports `POST /payments/verify`, `POST /payments/webhook` (rawBody signature check), `POST /payments/:order_id/retry`, `switch-to-cod`, `record-failure`, `dynamic-qr`, and `refund`.
- **Frontend (`gali-connect-main/src/routes/checkout.tsx`):**
  - Delivery option selector (`vendor_comes_to_me`, `delivery_partner`, `shop_delivery`, `self_pickup`, `booking`) driven by `vendor.delivery_configs`, `FULL` vs `ADVANCE` payment type, `upi`/`card`/`cod` selection, address selection/creation (`AddressModal`), Razorpay modal/script flow, `PaymentFailureModal`, and `/order-success`.

### 6.4 Orders & Tracking
- **Customer:** `GET /orders`, `GET /orders/:order_id`, `GET /orders/:order_id/timeline`, `GET /orders/:order_id/invoice` (PDF via `pdfkit`), `POST /orders/:order_id/cancel`, `POST /orders/:order_id/refund`, `PATCH /orders/:order_id/instructions`, `POST /orders/:id/reorder`, `POST /orders/:id/return`.
  - Frontend routes: `/orders`, `/orders/history`, `/orders/$orderId/track`, `OrderInvoiceModal`, `ActiveOrderTrackerPopup`.
- **Vendor:** `GET /vendors/orders`, `PATCH /vendors/orders/:order_id/status`, item rejection (`POST /vendors/orders/:order_id/items/:item_id/reject`), in-house rider assignment (`POST /vendors/orders/:order_id/assign-rider`, `/vendors/me/riders`).
- **Delivery Partner:** `delivery.routes.ts` (`/delivery/...`, `/rider/$orderId`), OTP delivery completion, cash-in-hand & cash settlements.

---

## 7. Vendor & Admin Dashboards

### 7.1 Vendor Dashboard (`/vendor/*`)
- **Layout & Guards:** `gali-connect-main/src/routes/vendor.tsx` wraps children in `VendorOrderNotificationProvider` and `PortalLayout`; redirects non-vendor users; shows onboarding/KYC wizard (`VendorKYCForm`) if not approved, `SuspendedVendorView` if suspended, `VendorPlanOnboarding` if no plan selected, and prompts `VendorStoreLocationModal` if GPS coordinates are missing.
- **Sub-routes:**
  - `/vendor` (`vendor.index.tsx`) — Timeframe KPI cards (`GET /vendors/me/dashboard`), Recharts revenue/orders charts, `LiveBroadcaster` (for roaming vendors), online/offline toggle, plan limits.
  - `/vendor/products` — Catalog, variants, multi-image uploader, CSV bulk upload.
  - `/vendor/orders` (`VendorDispatchRadar`, `VendorOrderAlertModal`) — Real-time order management and rider dispatch.
  - `/vendor/earnings` — Wallet balance, bank/UPI verification, `VendorWithdrawalModal`, CSV export, `VendorMonthlyInvoiceModal`.
  - `/vendor/membership`, `/vendor/membership/upgrade` — Plan management via Razorpay subscriptions.
  - `/vendor/location` (`daily-location-form.tsx`, `shop-location-form.tsx`) — Fixed shop & roaming daily location pinning.
  - `/vendor/reviews` (`VendorReviews.tsx`) — Rating summary & review feed.
  - `/vendor/analytics` (`VendorAnalytics.tsx`) — Gated backend endpoint `GET /vendors/me/analytics` (`requirePlan("premium")`).
  - `/vendor/coupons` (`VendorCoupons.tsx`, `CreateCouponModal.tsx`).
  - `/vendor/settings` (`VendorSettings.tsx`, `StoreTimingSettings.tsx`, `VendorBannerCarouselManager.tsx`, delivery option configs).

### 7.2 Admin Dashboard (`/admin/*`)
- **Layout & Guards:** `gali-connect-main/src/routes/admin/route.tsx` enforces `role === "admin" || role === "super_admin"`, renders `StorageAlertBanner` (R2 quota), `MaintenanceAlertModal`, and `PortalLayout`.
- **Backend (`backend/src/routes/v1/admin.routes.ts` & `admin-tracking-credits.routes.ts`):** All routes protected by `adminLimiter`, `authenticate`, `requireRole("admin", "super_admin")`.
- **Frontend Sub-routes (`gali-connect-main/src/routes/admin/*.tsx` + `src/components/admin/*.tsx`):**
  - `/admin` (`index.tsx` → `AdminOverview`), `/admin/orders`, `/admin/vendors` (`KYCReviewModal`, `VendorEarningsModal`, `VendorMembershipModal`), `/admin/create-partner`, `/admin/membership-plans`, `/admin/subscriptions`, `/admin/users`, `/admin/delivery` (`AddDeliveryBoyModal`, `DeliveryBoyDetailModal`), `/admin/tracking-credits`, `/admin/categories`, `/admin/products`, `/admin/cms` (banners, hero slides, video ads, announcements), `/admin/coupons`, `/admin/reports`, `/admin/notifications`, `/admin/support-tickets`, `/admin/audit-logs`, `/admin/razorpay`, `/admin/payouts`, `/admin/refunds`, `/admin/settings`, `/admin/customer-fees`, `/admin/faqs`, `/admin/how-to-use`.

---

## 8. Map Implementation

- **Libraries:** `leaflet` (`^1.9.4`), `react-leaflet` (`^5.0.0`), `@types/leaflet`.
- **Tile Layers (`gali-connect-main/src/components/maps/map-layers.ts` & `MapLayerToggle.tsx`):**
  - `streets`: Google Maps road tiles (`https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}`)
  - `satellite`: Google Maps hybrid satellite (`https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}`)
  - `osm`: OpenStreetMap fallback (`https://tile.openstreetmap.de/{z}/{x}/{y}.png`, cached offline by `public/sw.js`).
- **Frontend Map Components:**
  - `components/vendor/vendor-map.tsx` — Lazy-loaded client-only static shop pin with layer toggle (used on `/vendors/$vendorId`).
  - `components/marketplace/street-vendor-map.tsx` — Direct Leaflet DOM map for `/street-vendors` combining `/vendors/nearby`, `/vendors/nearby/daily`, and live WebSocket `WS_BASE_URL/roaming` updates with category-themed markers and custom popups.
  - `components/marketplace/AddressPinMap.tsx` — Draggable/clickable doorstep pin selector with city fallback coordinates (used in address modals and vendor location modals).
  - `components/orders/OrderLiveTrackingMap.tsx` — Full live order tracking with OSRM/road-routing (`lib/road-routing.ts`), polyline snapping (`snapPointToPolyline`), multi-pickup stops, ETA/distance metrics, arrival chime, and stale-location handling.
  - `components/delivery/DeliveryMapModal.tsx` & `RiderLiveNavigation.tsx` — Rider navigation views.
- **Backend Geospatial & Routing (`backend/src/modules/tracking/` & `utils/geo.ts`, `utils/geocoding.ts`):**
  - `utils/geo.ts` (`boundingBox`, `haversineDistanceKm`) for nearby vendor & daily-location queries.
  - `tracking.service.ts`, `tracking.algo.ts`, `route.provider.ts` — Supports `ROUTING_PROVIDER` (`osrm` | `ors` | `google`) with `DirectHaversineFallbackProvider`, caches routes/live state in Redis (or memory fallback), deducts `TrackingCreditWallet` credits per tracked order, and broadcasts updates via WebSocket `tracking:order:<id>`.

---

## 9. Vendor Reviews (and Product Reviews)

- **Database:** Two separate tables in `schema.prisma`:
  1. `VendorReview` (`vendor_reviews`) — Store-level ratings (`vendor_id`, `user_id`, `order_id`, `rating`, `title`, `comment`, `images[]`).
  2. `Review` (`reviews`) — Product-level ratings (`product_id`, `user_id`, `order_id`, `rating`, `title`, `comment`, `images`).
- **Submission Endpoints & UI:**
  - `ReviewModal` (`gali-connect-main/src/components/marketplace/review-modal.tsx`) is used on both `/vendors/$vendorId` (`targetType="vendor"` → `POST /vendors/:vendor_id/reviews`) and `/products/$productId` (`targetType="product"` → `POST /products/:product_id/reviews`).
  - Both backend endpoints (`vendor.service.ts#createReview`, `product.service.ts#createReview`) enforce one review per user per target (`ConflictError` if duplicate), require `ROLES.CUSTOMER`, insert the review, and update aggregate `rating` and `review_count` inside `prisma.$transaction`.
- **Gap Identified (See Section 13 Risks):**
  - `GET /vendors/me/reviews` (`vendor.service.ts#getMyReviews`) queries `prisma.review` (product reviews) rather than `prisma.vendorReview` (or a combined feed).
  - There is **no** public `GET /vendors/:vendor_id/reviews` or `GET /products/:product_id/reviews` listing endpoint wired to the vendor or product detail pages, so customers only see aggregate star scores (`rating`, `review_count`) and cannot read written review comments on `/vendors/$vendorId` or `/products/$productId`.

---

## 10. Existing PWA Manifest, Service Worker & Installation Logic

- **Manifest:** `gali-connect-main/public/manifest.webmanifest`
  - `name` / `short_name`: `"Vegamart"`, `start_url`: `"/"`, `scope`: `"/"`, `display`: `"standalone"`, `orientation`: `"portrait"`, `theme_color`: `"#16a34a"`, `background_color`: `"#ffffff"`, 4 icons (`icon-192.png`, `icon-512.png`, `maskable-192.png`, `maskable-512.png`).
  - Linked in `src/routes/__root.tsx` (`<link rel="manifest" href="/manifest.webmanifest">`), alongside Apple touch icon and mobile web-app meta tags.
- **Service Worker:** `gali-connect-main/public/sw.js` (`CACHE_NAME = "vegamart-v5"`)
  - Registered in `__root.tsx` on `window.load` via `src/lib/pwa.ts#registerServiceWorker()` (only on `localhost` or `https:`).
  - **Install:** Precaches manifest, icons, `/offline` route (`src/routes/offline.tsx`).
  - **Activate:** Cleans up older caches (`!== "vegamart-v5"`) and calls `clients.claim()`.
  - **Fetch:**
    - Bypasses `localhost` completely (prevents stale Vite HMR/SSR hydration mismatch).
    - Bypasses `/api`, `api.*`, `/ws`.
    - Navigation requests: network-first, caching `"/"`, falling back to cached request → `/offline` → `"/"`.
    - Map tiles (`tile.openstreetmap.de`, `tile.openstreetmap.org`, `basemaps.cartocdn.com`, `arcgisonline.com`): Stale-While-Revalidate in `vegamart-map-tiles-v1`.
    - Static same-origin assets (`image`, `font`, `script`, `style`): cache-first with network populate.
- **Install Prompt UI:**
  - `gali-connect-main/src/hooks/use-pwa-install.ts` captures `beforeinstallprompt` and `appinstalled`, detects standalone mode and iOS Safari, and persists 7-day dismissal in `localStorage` (`lg_install_dismissed_at`).
  - `gali-connect-main/src/components/system/install-app-banner.tsx` shows an install modal on `"/"` after `800ms` (Android/desktop) or `1200ms` (iOS with Safari Add-to-Home-Screen steps).

---

## 11. Store & Product Sharing Functionality

- **Product Sharing (`gali-connect-main/src/routes/products.$productId.tsx`):**
  - `handleShare()` constructs `${window.location.origin}/products/${product.id}`, calls `navigator.share({ title, text, url })` when available, and falls back to `navigator.clipboard.writeText(url)` with a `"Link copied to clipboard"` toast.
  - Route `head()` sets dynamic `<title>`, `description`, and `og:image` from SSR loader data for link previews.
- **Store Sharing (`gali-connect-main/src/routes/vendors.$vendorId.tsx`):**
  - `handleShare()` only uses `navigator.clipboard.writeText(window.location.href)` (does **not** invoke `navigator.share` on mobile).
  - Route `head()` sets dynamic `<title>`, `description`, and `og:image` from SSR loader data.
- **Other Share / Copy Surfaces:**
  - `OrderInvoiceModal.tsx` (copies order link), `DeliveryMapModal.tsx` (uses `navigator.share` with clipboard fallback), `delivery.tsx` (shares payment link), `vendor.orders.tsx` (copies order link).
- **Root Metadata (`__root.tsx`):** Notice root `og:image` points to `https://vegamart.in/favicon.ico` (`.ico` rather than `.png`, which many social scrapers reject) and `VendorDetail` sets `og:image` without resetting `og:title`/`og:url` per route.

---

## 12. Existing Authorization & Validation Mechanisms

### 12.1 Authentication & RBAC
- **JWT + Session Validation (`backend/src/middlewares/auth.middleware.ts`):**
  - `authenticate`: extracts `Bearer` token, verifies signature via `verifyAccessToken`, checks `Session` is still active (`is_active`) when `claims.session_id` is present (so logout, suspension, and password change revoke tokens immediately), and hydrates `vendor_id` / `delivery_id`.
  - `blockGuest`: rejects `GUEST_USER_ID` (`00000000-0000-0000-0000-000000000001`) on mutating customer actions (cart write, checkout, addresses, subscriptions).
  - `optionalAuthenticate`: attaches `req.user` if valid token is present, otherwise proceeds anonymously.
- **Role & Permission Enforcement (`backend/src/middlewares/rbac.middleware.ts`, `constants/roles.ts`):**
  - `requireRole(...roles)`: checks `req.user.role` (`customer`, `vendor`, `delivery`, `admin`, `super_admin`).
  - `requirePermission(...permissions)`: hydrates `role_permissions` from DB and checks granular permission slugs (e.g. `CATEGORIES_CREATE`, `VENDORS_APPROVE`, `PAYMENTS_REFUND`).
- **Subscription Enforcement (`backend/src/middlewares/subscription.middleware.ts`):**
  - `requirePlan(minPlan)` and `checkProductLimit` enforce tier gating (`basic`/`free`, `smart`, `premium`, `business`) and product count caps.
- **WebSocket Auth (`backend/src/realtime/realtime.ts`):**
  - Rooms `roaming` and `shop:<id>` are public; `vendor:<id>`, `order:<id>`, and `tracking:order:<id>` require a single-use ticket (`consumeRealtimeTicket`) or JWT plus DB ownership check (`canJoinOrderRoom`, `canJoinVendorRoom`).
- **Ownership Checks in Services:**
  - `vendorService.ensureOwned`, `productService.ensureOwnedProduct`, `uploadService.deleteFile` (verifies asset ownership for non-admins), `order.service.ts` / `checkout.service.ts` (order ownership checks).

### 12.2 Request Validation & Security
- **Zod Validation (`backend/src/middlewares/validate.ts` & `backend/src/validators/*.validators.ts`):**
  - Validates `params`, `query`, `body`, and `headers`, replaces `req.body` / merges parsed `req.query` / `req.params`, and formats errors into `ValidationError`. Most schemas use `.strict()`.
- **Rate Limiting & Abuse Protection:**
  - `ipAbuseGuard` in `security.ts` (300 req/min/IP sliding window).
  - `rate-limit.middleware.ts` (Redis-backed when available): `apiLimiter`, `authLimiter`, `otpLimiter` (keyed by IP + identifier), `paymentLimiter`, `uploadLimiter`, `adminLimiter`, `vendorLimiter`.
- **Headers & CORS:** Helmet CSP/HSTS/no-referrer in `security.ts`; `corsMiddleware` in `middlewares/cors.ts`.

---

## 13. Integration Risks, Discrepancies & Blockers

### High-Priority Bugs / Integration Risks Found in Current Codebase
1. **Unapplied Prisma Migration (`BLOCKER for schema-dependent features`):**
   - `20261123114000_add_address_map_and_location` is pending in the local database (`npx prisma migrate status`). Running migrations safely with `prisma migrate deploy` (after verifying production DB state) is required before relying on `Address.map_url` / `Address.exact_location` or adding new migrations.
2. **Subcategory Filtering Broken on `/vendors` (`categories.$categorySlug.tsx` vs `vendor.validators.ts`):**
   - `categories.$categorySlug.tsx` sends `?subcategory_id=<uuid>` to `GET /vendors`, but `listVendorsQuerySchema` (`vendor.validators.ts`) uses `.strict()` and only defines `category_id`, not `subcategory_id`. Requests with `subcategory_id` fail with a `400` Zod validation error, and `vendor.repository.ts` does not filter vendors by `subcategory_id`.
3. **Cart Persistence & Variant Pricing Mismatch (`cart-context.tsx` vs `checkout.validators.ts`):**
   - Frontend cart lives purely in `localStorage` (`vegamart_cart`) and does not sync with backend `/cart` routes.
   - `cart-context.tsx` calls `POST /checkout/preview` omitting `selected_unit` because `checkoutPreviewSchema.items` uses `.strict()` without `selected_unit` (even though `createOrderFromCartSchema.items` supports `selected_unit`). Consequently, non-default product variants preview at the base `product.price` in the cart/preview until actual order submission.
4. **Vendor Reviews Disconnected Between Submission and Display:**
   - `POST /vendors/:vendor_id/reviews` writes to `vendor_reviews` (`prisma.vendorReview`).
   - `GET /vendors/me/reviews` (`vendor.service.ts#getMyReviews`) reads `prisma.review` (product reviews), so vendor-level reviews never show up in `VendorReviews.tsx`.
   - No `GET /vendors/:vendor_id/reviews` or `GET /products/:product_id/reviews` list endpoints exist for customer detail pages.
5. **Payment Verification Authorization Gap (`backend/src/services/payment.service.ts`):**
   - In `paymentService.verifyPayment` (lines 97–102), `isAssignedDelivery` ends with `|| req.user?.role === "delivery"`, which evaluates to `true` for **any** authenticated delivery partner regardless of whether the order is assigned to them. Any upgrade touching payments should tighten this check to only the assigned `delivery_partner_id`.
6. **Vendor Category Stored as Free-Text String (`VendorProfile.category`) vs `Category` FK:**
   - `VendorProfile.category` is a nullable `VarChar(120)` storing `category.name` (e.g., `"Vegetables"`), whereas `Product.category_id` is a UUID foreign key to `Category.id` and `Product.subcategory_id` is an unindexed/unconstrained UUID. Renaming a `Category` in Admin does not update `VendorProfile.category`, and `vendors.index.tsx` matches `profile.category === targetCat` by exact string equality.
7. **Store Sharing & OG Preview Gaps:**
   - `vendors.$vendorId.tsx#handleShare` lacks `navigator.share` (unlike `products.$productId.tsx`).
   - `__root.tsx` uses `https://vegamart.in/favicon.ico` for default `og:image`/`twitter:image`, which social platforms (WhatsApp/X/LinkedIn) often fail to render; `icon-512.png` is preferable.
8. **CSP `connectSrc` in Production (`backend/src/middlewares/security.ts`):**
   - `securityHeaders` sets `connectSrc: ["'self'"]` on the Express API (fine for JSON responses, though if frontend and API share/proxy domains or Swagger UI is enabled, verify reverse-proxy CSP headers don't block `wss://api.vegamart.in` or OSRM/Nominatim/tile domains on the Nitro frontend).
9. **Legacy / Drift Artifacts in Repo:**
   - Root and `backend/` contain untracked/uncommitted files, `.patch` files, `scratch.ts`, and stale copy (e.g., `"Start the Go server on port 8080"` in `admin/index.tsx`). Ensure new work runs against clean, targeted diffs without touching production data or unrelated files.
10. **Service Worker Cache Version (`public/sw.js`):**
    - `CACHE_NAME = "vegamart-v5"` caches `/` and static assets in production; any frontend upgrade deployed to production must bump `CACHE_NAME` (or rely on hashed Vite asset filenames) so returning PWA users do not run stale JS bundles against updated APIs.

---

## 14. Phased Implementation & Upgrade Plan

All upgrades will follow the project rules: preserve existing functionality & production data, reuse existing components/services, avoid architectural rewrites, enforce backend auth/Zod validation, use additive Prisma migrations, maintain responsive UI, never expose secrets, test each feature, and never deploy without explicit authorization.

### Phase 0 — Baseline Verification & Environment Alignment (No Code Changes)
1. Confirm target database migration state (`npx prisma migrate status`) and verify whether `20261123114000_add_address_map_and_location` is already applied in production vs local dev.
2. Run existing backend test suite (`npm test`, `npm run typecheck`) and frontend build (`npm run build`, `npm run lint`) to establish a clean baseline.
3. Gather client's prioritized feature/requirement list against this baseline.

### Phase 1 — Schema & Data Integrity Foundations (Safe Additive Migrations)
1. Create forward-only, nullable/defaulted Prisma migrations (`prisma migrate dev --create-only` → review SQL → apply) for any new models or columns; never drop or destructively alter existing columns holding production data.
2. If touching categories/subcategories, add optional `category_id` / relation backfills safely without breaking legacy `VendorProfile.category` string consumers.
3. Tighten `paymentService.verifyPayment` delivery-partner ownership check and add `selected_unit` to `checkoutPreviewSchema.items` (with matching unit-price resolution in `checkout.service.ts`) if variant checkout previews are in scope.

### Phase 2 — Backend API Extensions & Validation
1. Extend existing Zod validators (`src/validators/*.ts`) and controllers/services rather than introducing parallel endpoints:
   - Fix `listVendorsQuerySchema` (`subcategory_id`) and `vendor.repository.ts` filter if category/subcategory browsing is upgraded.
   - Add public `GET /vendors/:vendor_id/reviews` and `GET /products/:product_id/reviews` endpoints and update `vendorService.getMyReviews` to include `VendorReview` records if reviews are upgraded.
   - Reuse `upload.routes.ts` (`POST /uploads`), `r2.client.ts`, `auth.middleware.ts`, `rbac.middleware.ts`, and `auditService.record` for any new media or role-gated features.
2. Add Jest + Supertest unit/integration tests in `backend/tests/` for every new or modified endpoint, covering auth, RBAC, validation failures, and ownership checks.

### Phase 3 — Frontend UI & PWA/Map/Sharing Upgrades
1. Reuse existing Radix UI primitives (`src/components/ui/`), `ApiClient` (`src/lib/api.ts`), `prepareImageForUpload` (`src/lib/image-upload.ts`), `AddressPinMap` / `VendorMap` / `OrderLiveTrackingMap`, and `ReviewModal`.
2. Upgrade store sharing in `vendors.$vendorId.tsx` to use `navigator.share` with clipboard fallback (matching `products.$productId.tsx`) and ensure OG metadata uses valid PNG/JPEG images.
3. Maintain responsive mobile-first layouts (respecting `BottomNav` / `PortalLayout` spacing) and verify SSR safety (`ClientOnly` / `typeof window !== "undefined"` guards for Leaflet, `localStorage`, and `navigator`).
4. Bump `CACHE_NAME` in `public/sw.js` when shipping production frontend changes that alter precached routes or PWA behavior.

### Phase 4 — End-to-End Verification & Pre-Deploy Sign-Off
1. Run backend `npm run typecheck && npm run lint && npm test` and frontend `npm run build && npm run lint`.
2. Manually verify critical end-to-end user journeys in local/staging environment (customer auth, vendor registration, product + image upload, cart/checkout preview + Razorpay/COD, order tracking, vendor & admin dashboards, PWA installability, map layers).
3. Present migration SQL, verification results, and diff summary for explicit authorization before any production deployment.
