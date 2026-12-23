export type VendorStatus = "pending" | "approved" | "rejected" | "suspended";

export type DayOfWeek =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export interface StoreDaySchedule {
  isOpen: boolean;
  open: string;
  close: string;
}

export interface StoreScheduleConfig {
  timezone?: string;
  useSameHours?: boolean;
  defaultOpen?: string;
  defaultClose?: string;
  days: Record<DayOfWeek, StoreDaySchedule>;
}

export interface StoreAvailability {
  isOpen: boolean;
  reason: "MANUAL" | "SCHEDULE" | "FORCE_OPEN" | "FORCE_CLOSE" | "TEMPORARY_CLOSE";
  statusText: string;
  displayMessage: string;
  nextOpenTime: string | null;
  nextCloseTime: string | null;
  autoScheduleEnabled: boolean;
  manualOverrideStatus?: string | null;
  manualOverrideUntil?: string | null;
  todaySchedule?: StoreDaySchedule | null;
}

export type VendorProfile = {
  vendor_id: string;
  description?: string;
  category_id?: string | null;
  category: string;
  vendor_category?: {
    id: string;
    name: string;
    slug: string;
    parent_id?: string | null;
  } | null;
  tags?: string;
  logo_url?: string;
  banner_url?: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  latitude?: number;
  longitude?: number;
  delivery_radius_km: number;
  business_hours?: string;
  min_order: number;
  delivery_fee: number;
  rating: number;
  review_count: number;
  is_open: boolean;
  auto_schedule_enabled?: boolean;
  store_schedule?: StoreScheduleConfig;
  manual_override_status?: string | null;
  manual_override_until?: string | null;
  store_availability?: StoreAvailability;
  provides_delivery?: boolean;
  personal_store_enabled?: boolean;
  personal_store_eligible?: boolean;
  phone?: string;
  owner_name: string;
};

export type Vendor = {
  id: string;
  user_id: string;
  business_name: string;
  slug: string;
  status: VendorStatus;
  is_verified: boolean;
  is_sponsored?: boolean;
  personal_store_enabled?: boolean;
  personal_store_eligible?: boolean;
  sponsored_until?: string | null;
  sponsored_priority?: number;
  logo_url?: string | null;
  commission_rate?: number;
  membership_tier?: string;
  membership_plan_id?: string | null;
  membership_expires_at?: string | null;
  membership_plan?: {
    id: string;
    name: string;
    slug: string;
    price: number;
    billing_period: string;
    features: string[];
    product_limit: number;
    commission_rate: number;
    includes_sponsorship: boolean;
  } | null;
  profile?: VendorProfile;
  category_id?: string | null;
  category?: string | null;
  vendor_category?: {
    id: string;
    name: string;
    slug: string;
    parent_id?: string | null;
  } | null;
  city?: string;
  state?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  delivery_radius_km?: number;
  provides_delivery?: boolean;
  is_open?: boolean;
  auto_schedule_enabled?: boolean;
  store_schedule?: StoreScheduleConfig;
  manual_override_status?: string | null;
  manual_override_until?: string | null;
  store_availability?: StoreAvailability;
  distance_km?: number;
  eta_min?: number;
  free_delivery_min_order?: number;
};

export type ProductImage = {
  id: string;
  product_id: string;
  url: string;
  sort_order: number;
  is_primary: boolean;
};

export type Product = {
  id: string;
  vendor_id: string;
  category_id: string;
  subcategory_id?: string;
  name: string;
  slug: string;
  description?: string;
  price: number;
  mrp: number;
  tax_rate?: number;
  unit: string;
  variants?: { unit: string; price: number; mrp: number }[];
  is_active: boolean;
  is_featured: boolean;
  is_vegetarian?: boolean | null;
  is_available?: boolean;
  rating: number;
  review_count: number;
  tag?: string;
  stock?: number;
  total_stock?: number;
  images?: ProductImage[];
  vendor?: Vendor;
};

export type Category = {
  id: string;
  parent_id?: string | null;
  name: string;
  slug: string;
  icon: string;
  color: string;
  image_url?: string;
  sort_order: number;
  is_active: boolean;
  vendor_count?: number;
};

/**
 * Delivery address attached to an order detail. The backend projects this from
 * the Address model and does NOT expose line1/street/city/pincode on orders -
 * `full_address` is the canonical, human-readable address string.
 */
export type OrderAddress = {
  id: string;
  label: string;
  full_address: string;
  landmark: string | null;
  country: string | null;
};

export type CouponType = "PERCENTAGE" | "FIXED" | "FREE_DELIVERY";

export type Coupon = {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  max_discount: number | null;
  min_order_value: number | null;
  usage_limit: number;
  per_user_limit: number;
  used_count?: number;
  valid_from: string;
  valid_until: string;
  is_active: boolean;
  applies_to_vendor_ids?: string | null;
  applies_to_product_ids?: string | null;
  applies_to_category_ids?: string | null;
  created_by_vendor_id?: string | null;
  created_at?: string;
  updated_at?: string;
};

/** Shape returned by POST /coupons/validate. */
export type CouponValidation = {
  coupon: Pick<Coupon, "id" | "code" | "type">;
  discount: number;
  eligible_subtotal: number;
  group_discounts: Record<string, number>;
};
