/**
 * Type-safe API Client for VegaMart Node/Express Backend (http://localhost:8080/api/v1).
 * Features automatic JWT Bearer token header injection and fallback error handling.
 */

export const API_BASE_URL = (() => {
  const envUrl = import.meta.env.VITE_API_BASE_URL;

  if (typeof window !== "undefined") {
    // 1. Production domain detection: vegamart.in -> api.vegamart.in
    const hostname = window.location.hostname;
    if (hostname === "vegamart.in" || hostname.endsWith(".vegamart.in")) {
      return "https://api.vegamart.in/api/v1";
    }

    // 2. Explicitly configured non-localhost environment variable
    if (envUrl && !envUrl.includes("localhost") && !envUrl.includes("127.0.0.1")) {
      return envUrl;
    }

    // 3. Localhost development
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return envUrl || "http://localhost:8081/api/v1";
    }

    // 4. Local network IP development (e.g. testing from mobile phone over Wi-Fi 192.168.x.x)
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
      return `http://${hostname}:8081/api/v1`;
    }

    return envUrl || "/api/v1";
  }

  // SSR environment
  if (envUrl && !envUrl.includes("localhost")) {
    return envUrl;
  }
  return "http://127.0.0.1:8081/api/v1";
})();

export const WS_BASE_URL = (() => {
  if (API_BASE_URL.startsWith("https://")) {
    return API_BASE_URL.replace(/^https:\/\//, "wss://");
  }
  if (API_BASE_URL.startsWith("http://")) {
    return API_BASE_URL.replace(/^http:\/\//, "ws://");
  }
  if (typeof window !== "undefined") {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}${API_BASE_URL}`;
  }
  return API_BASE_URL;
})();

export const ACCESS_TOKEN_KEY = "vegamart_access_token";
export const REFRESH_TOKEN_KEY = "vegamart_refresh_token";
export const USER_STORAGE_KEY = "vegamart_user";
export const AUTH_SESSION_EVENT = "vegamart:auth-session";

export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: Record<string, string>;
  };
  pagination?: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
    has_next: boolean;
    has_prev: boolean;
  };
}

export function formatErrorMessage(
  error?: { code?: string; message?: string; details?: Record<string, string> | Array<{ path?: string | string[]; message?: string }> } | null,
  fallback = "An unexpected error occurred",
): string {
  if (!error) return fallback;

  if (error.details) {
    if (Array.isArray(error.details) && error.details.length > 0) {
      const messages = error.details.map((d) => d.message || JSON.stringify(d)).filter(Boolean);
      if (messages.length > 0) return messages.join(" • ");
    } else if (typeof error.details === "object" && Object.keys(error.details).length > 0) {
      // If the details only contain raw DB field metadata (e.g. { fields: "vendor_id, slug" }), prefer the human-readable error.message
      if (Object.keys(error.details).length === 1 && "fields" in error.details && error.message) {
        return error.message;
      }
      const detailList = Object.entries(error.details)
        .filter(([field]) => field !== "fields")
        .map(([field, msg]) => {
          const cleanField = field
            .replace(/^body\./, "")
            .replace(/_/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase());
          return `${cleanField}: ${msg}`;
        })
        .join(" • ");
      return detailList || error.message || fallback;
    }
  }

  return error.message || fallback;
}

export interface AuthSessionPayload<TUser = unknown> {
  access_token: string;
  refresh_token: string;
  user: TUser;
}

export const authStorage = {
  getAccessToken() {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  },
  getRefreshToken() {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  },
  saveSession<TUser>(session: AuthSessionPayload<TUser>) {
    if (typeof window === "undefined") return;
    localStorage.setItem(ACCESS_TOKEN_KEY, session.access_token);
    localStorage.setItem(REFRESH_TOKEN_KEY, session.refresh_token);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(session.user));
  },
  clearSession() {
    if (typeof window === "undefined") return;
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  },
};

let refreshInFlight: Promise<boolean> | null = null;

class ApiClient {
  private getHeaders(): HeadersInit {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    if (typeof window !== "undefined") {
      const token = authStorage.getAccessToken();
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
    }

    return headers;
  }

  async request<T>(
    endpoint: string,
    options: RequestInit = {},
    allowRefresh = true,
  ): Promise<ApiResponse<T>> {
    const url = `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

    try {
      const headers = {
        ...this.getHeaders(),
        ...options.headers,
      } as Record<string, string>;

      if (options.body instanceof FormData) {
        delete headers["Content-Type"];
      }

      const res = await fetch(url, {
        ...options,
        headers,
      });

      // Handle service unavailable gracefully
      if (res.status === 503) {
        const bodyText = await res.text();
        try {
          const body = JSON.parse(bodyText) as { maintenance?: boolean; message?: string };
          if (body && body.maintenance === true) {
            if (
              typeof window !== "undefined" &&
              !window.location.pathname.startsWith("/maintenance")
            ) {
              window.location.assign("/maintenance");
            }
            return {
              success: false,
              error: {
                code: "MAINTENANCE_MODE",
                message: body.message ?? "This site is currently undergoing maintenance.",
              },
            };
          }
        } catch {
          // fall through to the generic 503 handling below
        }
        return {
          success: false,
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Backend service is not running. Please start the Node backend on port 8080.",
          },
        };
      }

      // Handle not found gracefully
      if (res.status === 404) {
        return {
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "Resource not found.",
          },
        };
      }

      const json = await this.parseResponse<T>(res);
      if (res.status === 401 && allowRefresh && this.shouldRefresh(endpoint)) {
        const refreshed = await this.refreshSession();
        if (refreshed) {
          return this.request<T>(endpoint, options, false);
        }
      }

      return json;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.warn(`[API] Connection error for ${endpoint}:`, errMsg);
      return {
        success: false,
        error: {
          code: "NETWORK_ERROR",
          message:
            "Unable to connect to VegaMart backend. Make sure the server is running on port 8080.",
        },
      };
    }
  }

  private async parseResponse<T>(res: Response): Promise<ApiResponse<T>> {
    const text = await res.text();
    if (!text) {
      return { success: res.ok } as ApiResponse<T>;
    }

    try {
      return JSON.parse(text) as ApiResponse<T>;
    } catch {
      console.error("[API ERROR] URL:", res.url, "TEXT:", text);
      return {
        success: false,
        error: {
          code: "INVALID_RESPONSE",
          message: "Backend returned a response that could not be parsed.",
        },
      };
    }
  }

  private shouldRefresh(endpoint: string) {
    const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    const refreshSkipped = [
      "/auth/login",
      "/auth/register",
      "/auth/guest",
      "/auth/login/otp/send",
      "/auth/login/otp/verify",
      "/auth/refresh",
      "/auth/logout",
      "/auth/forgot-password",
      "/auth/reset-password",
      "/auth/google/url",
      "/auth/google/callback",
    ];

    return (
      !!authStorage.getRefreshToken() &&
      !refreshSkipped.some((authPath) => path.startsWith(authPath))
    );
  }

  private refreshSession(): Promise<boolean> {
    // Single-flight refresh: when several requests 401 at once (e.g. react-query
    // refetching on window focus), only one token rotation should hit the server.
    // Concurrent callers all await the same promise; otherwise the first rotation
    // revokes the refresh token and the rest fail and wipe the session.
    if (!refreshInFlight) {
      refreshInFlight = this.performRefresh().finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  }

  private async performRefresh() {
    const refreshToken = authStorage.getRefreshToken();
    if (!refreshToken) return false;

    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    const json = await this.parseResponse<AuthSessionPayload>(res);

    if (res.ok && json.success && json.data?.access_token && json.data?.refresh_token) {
      authStorage.saveSession(json.data);
      window.dispatchEvent(new CustomEvent(AUTH_SESSION_EVENT, { detail: json.data }));
      return true;
    }

    authStorage.clearSession();
    window.dispatchEvent(new CustomEvent(AUTH_SESSION_EVENT, { detail: null }));
    return false;
  }

  get<T>(endpoint: string, options?: Omit<RequestInit, "method">) {
    return this.request<T>(endpoint, { ...options, method: "GET" });
  }

  post<T>(endpoint: string, data?: unknown) {
    const isFormData = data instanceof FormData;
    return this.request<T>(endpoint, {
      method: "POST",
      body: isFormData ? (data as FormData) : data ? JSON.stringify(data) : undefined,
    });
  }

  put<T>(endpoint: string, data?: unknown) {
    const isFormData = data instanceof FormData;
    return this.request<T>(endpoint, {
      method: "PUT",
      body: isFormData ? (data as FormData) : data ? JSON.stringify(data) : undefined,
    });
  }

  patch<T>(endpoint: string, data?: unknown) {
    const isFormData = data instanceof FormData;
    return this.request<T>(endpoint, {
      method: "PATCH",
      body: isFormData ? (data as FormData) : data ? JSON.stringify(data) : undefined,
    });
  }

  delete<T>(endpoint: string) {
    return this.request<T>(endpoint, { method: "DELETE" });
  }

  uploadWithProgress<T>(
    endpoint: string,
    formData: FormData,
    onProgress: (progress: { loaded: number; total: number; speed: number }) => void
  ): Promise<ApiResponse<T>> {
    return new Promise((resolve) => {
      const url = `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
      const xhr = new XMLHttpRequest();
      const startTime = Date.now();

      xhr.open("POST", url);

      const headers = this.getHeaders() as Record<string, string>;
      delete headers["Content-Type"];

      for (const [key, value] of Object.entries(headers)) {
        xhr.setRequestHeader(key, value);
      }

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const timeElapsed = Math.max((Date.now() - startTime) / 1000, 0.1);
          const speed = e.loaded / timeElapsed; // bytes per second
          onProgress({
            loaded: e.loaded,
            total: e.total,
            speed,
          });
        }
      };

      xhr.onload = () => {
        try {
          const json = JSON.parse(xhr.responseText);
          resolve(json);
        } catch {
          resolve({
            success: false,
            error: { code: "INVALID_RESPONSE", message: "Backend returned a response that could not be parsed." },
          } as ApiResponse<T>);
        }
      };

      xhr.onerror = () => {
        resolve({
          success: false,
          error: { code: "NETWORK_ERROR", message: "Network error during upload" },
        } as ApiResponse<T>);
      };

      xhr.send(formData);
    });
  }
}

export const api = new ApiClient();

export interface MaintenanceStatusPayload {
  maintenance: boolean;
  message: string | null;
}

export const checkMaintenanceStatus = () =>
  api.get<MaintenanceStatusPayload>("/system/maintenance/status");

// ── Vendor Status & Nearby APIs ────────────────────────────────────────────
export const toggleVendorStatus = (isOpen: boolean) =>
  api.put("/vendors/me/availability", { is_open: isOpen });

export const getNearbyVendors = (lat: number, lng: number, radiusKm = 5) =>
  api.get(`/vendors/nearby?lat=${lat}&lng=${lng}&radius=${radiusKm}`);

export const updateVendorLocation = (lat: number, lng: number) =>
  api.put("/vendors/me/location", { lat, lng });

// ── Vendor Daily Location APIs ────────────────────────────────────────────
export interface DailyLocationData {
  id: string;
  vendor_id: string;
  broadcast_date: string;
  area: string;
  landmark: string | null;
  address: string;
  latitude: number;
  longitude: number;
  start_time: string | null;
  end_time: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UpsertDailyLocationPayload {
  area: string;
  landmark?: string | null;
  address: string;
  latitude: number;
  longitude: number;
  start_time?: string | null;
  end_time?: string | null;
  notes?: string | null;
  is_active?: boolean;
}

export const getMyDailyLocation = () =>
  api.get<{
    vendor: { id: string; business_name: string; slug: string; roaming: boolean };
    location: DailyLocationData | null;
  }>("/vendors/me/daily-location");

export const upsertDailyLocation = (data: UpsertDailyLocationPayload) =>
  api.put<DailyLocationData>("/vendors/me/daily-location", data);

export const removeDailyLocation = () => api.delete("/vendors/me/daily-location");

export const getVendorDailyLocation = (vendorId: string) =>
  api.get<{
    vendor: {
      id: string;
      business_name: string;
      slug: string;
      category: string | null;
      logo_url: string | null;
      rating: number;
      review_count: number;
      is_verified: boolean;
      roaming: boolean;
    };
    location: DailyLocationData | null;
  }>(`/vendors/${vendorId}/daily-location`);

export const getNearbyDailyLocations = (lat: number, lng: number, radiusKm = 5) =>
  api.get(`/vendors/nearby/daily?lat=${lat}&lng=${lng}&radius=${radiusKm}`);

// ── Hero Slides (Admin) ──────────────────────────────────────────────
export interface HeroSlide {
  id: string;
  title: string;
  subtitle: string | null;
  body: string | null;
  image_url: string | null;
  link_url: string | null;
  link_text: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface HeroSlideListResponse {
  rows: HeroSlide[];
  total: number;
  page: number;
  perPage: number;
}

export const getHeroSlides = () => api.get<HeroSlideListResponse>("/admin/hero-slides");

export const createHeroSlide = (data: {
  title: string;
  subtitle?: string;
  body?: string;
  image_url?: string;
  link_url?: string;
  link_text?: string;
  is_active?: boolean;
  sort_order?: number;
}) => api.post<HeroSlide>("/admin/hero-slides", data);

export const updateHeroSlide = (
  id: string,
  data: {
    title?: string;
    subtitle?: string;
    body?: string;
    image_url?: string;
    link_url?: string;
    link_text?: string;
    is_active?: boolean;
    sort_order?: number;
  },
) => api.patch<HeroSlide>(`/admin/hero-slides/${id}`, data);

export const deleteHeroSlide = (id: string) => api.delete(`/admin/hero-slides/${id}`);

export const publishHeroSlide = (id: string) => api.post(`/admin/hero-slides/${id}/publish`);

export const unpublishHeroSlide = (id: string) => api.post(`/admin/hero-slides/${id}/unpublish`);

// ── Featured Products ─────────────────────────────────────────────────
export interface FeaturedProductImage {
  id: string;
  url: string;
  alt_text: string | null;
  sort_order: number;
  is_primary: boolean;
}

export interface FeaturedProduct {
  id: string;
  name: string;
  slug: string;
  price: number;
  mrp: number;
  images: FeaturedProductImage[];
  rating: number;
  review_count: number;
  is_featured: boolean;
  vendor_id: string;
}

export const getFeaturedProducts = (
  cityOrOpts?: string | { city?: string; latitude?: number | string | null; longitude?: number | string | null }
) => {
  const params = new URLSearchParams();
  if (typeof cityOrOpts === "string") {
    if (cityOrOpts) params.set("city", cityOrOpts);
  } else if (cityOrOpts) {
    if (cityOrOpts.latitude != null && cityOrOpts.longitude != null) {
      params.set("lat", String(cityOrOpts.latitude));
      params.set("lng", String(cityOrOpts.longitude));
    } else if (cityOrOpts.city) {
      params.set("city", cityOrOpts.city);
    }
  }
  const qs = params.toString();
  return api.get<{ rows: FeaturedProduct[]; total: number }>(
    qs ? `/products/featured?${qs}` : "/products/featured"
  );
};

export interface NearbyPlacePreview {
  name: string;
  place_type: string;
  distance_km: number;
}

export const getNearbyPlacesPreview = (lat: number, lng: number, radiusKm: number) =>
  api.get<{
    places: NearbyPlacePreview[];
    radius_km: number;
    informational_only: boolean;
    source: string;
  }>(`/locations/nearby-places?lat=${lat}&lng=${lng}&radius_km=${radiusKm}`);

// ── Maintenance Reminders (Admin) ──────────────────────────────────────
export interface MaintenanceTask {
  type: string;
  label: string;
  description: string;
  dev_note: string;
  severity: "critical" | "high" | "medium" | "low";
  cadence_days: number;
  done_at: string | null;
  due_at: string;
  status: "due" | "upcoming";
  overdue_days: number;
}

export interface MaintenanceStatus {
  baseline: string;
  contact: { contact_email: string | null; contact_phone: string | null };
  next_due_at: string | null;
  tasks: MaintenanceTask[];
}

export const getMaintenanceStatus = () => api.get<MaintenanceStatus>("/admin/maintenance");

export const completeMaintenanceTask = (type: string) =>
  api.post<MaintenanceStatus>(`/admin/maintenance/${encodeURIComponent(type)}/done`);

export const updateMaintenanceContact = (data: {
  contact_email?: string | null;
  contact_phone?: string | null;
}) => api.patch<MaintenanceStatus>("/admin/maintenance/contact", data);
