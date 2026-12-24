import { useId } from "react";
import {
  FileText,
  Globe,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Utensils,
} from "lucide-react";

export const SOCIAL_PLATFORM_LIST = [
  "instagram",
  "facebook",
  "whatsapp",
  "youtube",
  "telegram",
  "x",
  "linkedin",
  "website",
  "email",
  "custom",
] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORM_LIST)[number];

export const SOCIAL_ICON_LIST = [
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "youtube", label: "YouTube" },
  { id: "telegram", label: "Telegram" },
  { id: "x", label: "X" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "website", label: "Globe" },
  { id: "email", label: "Mail" },
  { id: "link", label: "Link" },
  { id: "map-pin", label: "Location" },
  { id: "phone", label: "Phone" },
  { id: "utensils", label: "Menu / Food" },
  { id: "shopping-bag", label: "Shop Bag" },
  { id: "message-circle", label: "Chat" },
  { id: "star", label: "Featured" },
  { id: "file-text", label: "Catalogue" },
  { id: "store", label: "Store" },
  { id: "sparkles", label: "Offers" },
] as const;

export type SocialIconOption = (typeof SOCIAL_ICON_LIST)[number]["id"];

export interface SocialLinkRecord {
  id: string;
  platform: string;
  icon?: string | null;
  label: string | null;
  url: string;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface VendorSocialLink extends SocialLinkRecord {
  vendor_id: string;
}

export function parsePlatformSocialLinks(raw: unknown): SocialLinkRecord[] {
  if (!raw) return [];
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((rec, idx) => ({
        id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `platform-social-${idx + 1}`,
        platform: typeof rec.platform === "string" ? rec.platform : "custom",
        icon: typeof rec.icon === "string" ? rec.icon : null,
        label: typeof rec.label === "string" ? rec.label : null,
        url: typeof rec.url === "string" ? rec.url : "",
        is_active: rec.is_active !== false,
        sort_order: typeof rec.sort_order === "number" ? rec.sort_order : idx,
      }))
      .sort((a, b) => a.sort_order - b.sort_order);
  } catch {
    return [];
  }
}

export interface SocialPlatformMeta {
  id: SocialPlatform;
  name: string;
  defaultIcon: SocialIconOption;
  placeholder: string;
  hint: string;
  badgeClass: string;
  iconColorClass: string;
}

export const SOCIAL_PLATFORM_META: Record<SocialPlatform, SocialPlatformMeta> = {
  instagram: {
    id: "instagram",
    name: "Instagram",
    defaultIcon: "instagram",
    placeholder: "https://instagram.com/yourshop",
    hint: "Paste your full Instagram profile URL.",
    badgeClass: "bg-pink-500/10 text-pink-600 border-pink-500/20",
    iconColorClass: "text-pink-600",
  },
  facebook: {
    id: "facebook",
    name: "Facebook",
    defaultIcon: "facebook",
    placeholder: "https://facebook.com/yourshop",
    hint: "Paste your Facebook Page or profile URL.",
    badgeClass: "bg-blue-600/10 text-blue-600 border-blue-600/20",
    iconColorClass: "text-blue-600",
  },
  whatsapp: {
    id: "whatsapp",
    name: "WhatsApp",
    defaultIcon: "whatsapp",
    placeholder: "https://wa.me/919876543210",
    hint: "Paste a https://wa.me/... chat or channel URL.",
    badgeClass: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
    iconColorClass: "text-emerald-600",
  },
  youtube: {
    id: "youtube",
    name: "YouTube",
    defaultIcon: "youtube",
    placeholder: "https://youtube.com/@yourchannel",
    hint: "Paste your YouTube channel or video URL.",
    badgeClass: "bg-red-500/10 text-red-600 border-red-500/20",
    iconColorClass: "text-red-600",
  },
  telegram: {
    id: "telegram",
    name: "Telegram",
    defaultIcon: "telegram",
    placeholder: "https://t.me/yourchannel",
    hint: "Paste your Telegram channel or username URL.",
    badgeClass: "bg-sky-500/10 text-sky-600 border-sky-500/20",
    iconColorClass: "text-sky-600",
  },
  x: {
    id: "x",
    name: "X",
    defaultIcon: "x",
    placeholder: "https://x.com/yourhandle",
    hint: "Paste your X (Twitter) profile URL.",
    badgeClass: "bg-zinc-500/10 text-zinc-900 dark:text-zinc-100 border-zinc-500/20",
    iconColorClass: "text-zinc-900 dark:text-zinc-100",
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    defaultIcon: "linkedin",
    placeholder: "https://linkedin.com/company/yourshop",
    hint: "Paste your LinkedIn profile or company page URL.",
    badgeClass: "bg-blue-700/10 text-blue-700 border-blue-700/20",
    iconColorClass: "text-blue-700",
  },
  website: {
    id: "website",
    name: "Website",
    defaultIcon: "website",
    placeholder: "https://yourstore.com",
    hint: "Paste your official https:// website URL.",
    badgeClass: "bg-indigo-500/10 text-indigo-600 border-indigo-500/20",
    iconColorClass: "text-indigo-600",
  },
  email: {
    id: "email",
    name: "Email",
    defaultIcon: "email",
    placeholder: "orders@yourstore.com",
    hint: "Enter your support email address or mailto: link.",
    badgeClass: "bg-amber-500/10 text-amber-600 border-amber-500/20",
    iconColorClass: "text-amber-600",
  },
  custom: {
    id: "custom",
    name: "Custom",
    defaultIcon: "link",
    placeholder: "https://example.com/menu",
    hint: "Paste any safe https://, http://, or mailto: link.",
    badgeClass: "bg-slate-500/10 text-slate-700 dark:text-slate-200 border-slate-500/20",
    iconColorClass: "text-slate-700 dark:text-slate-200",
  },
};

export function getSocialPlatformMeta(platform: string): SocialPlatformMeta {
  const key = platform.trim().toLowerCase() as SocialPlatform;
  return SOCIAL_PLATFORM_META[key] || SOCIAL_PLATFORM_META.custom;
}

const UNSAFE_SCHEME = /^(javascript|data|vbscript|file|blob|about):/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function sanitizeSafeSocialHref(
  rawUrl: string | null | undefined,
  platform?: string,
): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (UNSAFE_SCHEME.test(trimmed.replace(/\s+/g, ""))) return null;

  const normalizedPlatform = (platform || "").trim().toLowerCase();
  if (normalizedPlatform === "email") {
    const email = trimmed.toLowerCase().startsWith("mailto:") ? trimmed.slice(7).trim() : trimmed;
    if (!EMAIL_PATTERN.test(email) || email.includes("?")) return null;
    return `mailto:${email}`;
  }

  if (trimmed.toLowerCase().startsWith("mailto:")) {
    if (normalizedPlatform && normalizedPlatform !== "custom") return null;
    const email = trimmed.slice(7).trim();
    if (!EMAIL_PATTERN.test(email) || email.includes("?")) return null;
    return `mailto:${email}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function SocialPlatformIcon({
  platform,
  icon,
  className = "h-6 w-6",
}: {
  platform: string;
  icon?: string | null;
  className?: string;
}) {
  const igGradId = useId();
  const mapsGradId = useId();
  const key = (icon || platform || "link").trim().toLowerCase();

  switch (key) {
    case "instagram":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <defs>
            <linearGradient id={igGradId} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FED373" />
              <stop offset="30%" stopColor="#F15245" />
              <stop offset="65%" stopColor="#D92E7F" />
              <stop offset="100%" stopColor="#6228D7" />
            </linearGradient>
          </defs>
          <rect width="22" height="22" x="1" y="1" rx="6" fill={`url(#${igGradId})`} />
          <rect
            width="13"
            height="13"
            x="5.5"
            y="5.5"
            rx="3.75"
            fill="none"
            stroke="#fff"
            strokeWidth="1.8"
          />
          <circle cx="12" cy="12" r="3.1" fill="none" stroke="#fff" strokeWidth="1.8" />
          <circle cx="15.8" cy="8.2" r="1.05" fill="#fff" />
        </svg>
      );
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="11" fill="#1877F2" />
          <path
            d="M15.1 12.9l.5-3.1h-3v-2c0-.9.4-1.7 1.8-1.7h1.4V3.5s-1.2-.2-2.4-.2c-2.5 0-4.1 1.5-4.1 4.2v2.3H6.7v3.1h2.6V22h3.3v-9.1h2.5z"
            fill="#fff"
          />
        </svg>
      );
    case "whatsapp":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="11" fill="#25D366" />
          <path
            d="M12 5.4a6.5 6.5 0 0 0-5.6 9.8l-.8 2.9 3-.8A6.5 6.5 0 1 0 12 5.4Z"
            fill="none"
            stroke="#fff"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <path
            d="M9.7 9.1c-.2-.4-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.1s.9 2.5 1 2.6c.1.2 1.8 2.8 4.4 3.8 2.1.8 2.6.7 3 .6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2-.1-.1-.2-.2-.5-.3l-1.5-.7c-.2-.1-.4-.1-.5.1-.2.2-.6.7-.7.9-.1.2-.3.2-.5.1-.3-.1-1.1-.4-2-1.3-.8-.7-1.3-1.5-1.4-1.8-.2-.2 0-.4.1-.5l.4-.4c.1-.1.2-.3.3-.4.1-.1.1-.3 0-.4l-.7-1.5z"
            fill="#fff"
          />
        </svg>
      );
    case "youtube":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="#FF0000" />
          <path d="M10 9l5.8 3-5.8 3V9z" fill="#fff" />
        </svg>
      );
    case "telegram":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="11" fill="#229ED9" />
          <path
            d="M17.3 7.6 6.1 11.9c-.8.3-.8.8-.1 1l2.8.9 6.6-4.1c.3-.2.6-.1.4.1l-5.3 4.8-.2 3c.3 0 .5-.1.7-.3l1.6-1.5 2.7 2c.5.3.9.1 1-.5l1.9-8.8c.2-.7-.3-1.1-.9-.9Z"
            fill="#fff"
          />
        </svg>
      );
    case "x":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="11" fill="#0F1419" />
          <path
            d="M15.7 6.5h2l-4.4 5 5.2 6.8h-4.1l-3.2-4.2-3.6 4.2h-2l4.7-5.4-5-6.4h4.2l2.9 3.8 3.3-3.8zm-.7 10.6h1.1L9.1 7.6H7.9l7.1 9.5z"
            fill="#fff"
          />
        </svg>
      );
    case "linkedin":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect width="22" height="22" x="1" y="1" rx="5" fill="#0A66C2" />
          <path
            d="M7.4 9.8H4.9v9.4h2.5V9.8zm-.1-3.1a1.45 1.45 0 1 0-2.9 0 1.45 1.45 0 0 0 2.9 0zm11.8 6.5c0-2.4-1.3-3.6-3.2-3.6-1.4 0-2.1.8-2.4 1.3V9.8h-2.5v9.4h2.5v-5c0-1.3.3-2.5 1.8-2.5 1.4 0 1.5 1.2 1.5 2.6v4.9h2.3v-6z"
            fill="#fff"
          />
        </svg>
      );
    case "website":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" fill="#2563EB" />
          <ellipse cx="12" cy="12" rx="4.4" ry="10.2" fill="none" stroke="#fff" strokeWidth="1.4" />
          <path d="M2.2 9.2h19.6M2.2 14.8h19.6" stroke="#fff" strokeWidth="1.4" />
          <circle cx="12" cy="12" r="10.2" fill="none" stroke="#fff" strokeWidth="1.4" />
        </svg>
      );
    case "email":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-amber-500 text-white ${className}`} aria-hidden="true">
          <Mail className="h-[58%] w-[58%]" />
        </span>
      );
    case "map-pin":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <defs>
            <linearGradient id={mapsGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#EA4335" />
              <stop offset="50%" stopColor="#FBBC04" />
              <stop offset="100%" stopColor="#34A853" />
            </linearGradient>
          </defs>
          <path
            d="M12 2.2c-4 0-7.2 3.2-7.2 7.2 0 5.3 7.2 12.4 7.2 12.4s7.2-7.1 7.2-12.4c0-4-3.2-7.2-7.2-7.2z"
            fill={`url(#${mapsGradId})`}
          />
          <circle cx="12" cy="9.3" r="3" fill="#fff" />
          <circle cx="12" cy="9.3" r="1.4" fill="#4285F4" />
        </svg>
      );
    case "phone":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-emerald-600 text-white ${className}`} aria-hidden="true">
          <Phone className="h-[56%] w-[56%]" />
        </span>
      );
    case "utensils":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-orange-500 text-white ${className}`} aria-hidden="true">
          <Utensils className="h-[56%] w-[56%]" />
        </span>
      );
    case "shopping-bag":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-violet-600 text-white ${className}`} aria-hidden="true">
          <ShoppingBag className="h-[56%] w-[56%]" />
        </span>
      );
    case "message-circle":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-teal-600 text-white ${className}`} aria-hidden="true">
          <MessageCircle className="h-[56%] w-[56%]" />
        </span>
      );
    case "star":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-amber-500 text-white ${className}`} aria-hidden="true">
          <Star className="h-[56%] w-[56%] fill-current" />
        </span>
      );
    case "file-text":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-cyan-600 text-white ${className}`} aria-hidden="true">
          <FileText className="h-[56%] w-[56%]" />
        </span>
      );
    case "store":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-emerald-700 text-white ${className}`} aria-hidden="true">
          <Store className="h-[56%] w-[56%]" />
        </span>
      );
    case "sparkles":
      return (
        <span className={`inline-grid place-items-center rounded-full bg-fuchsia-600 text-white ${className}`} aria-hidden="true">
          <Sparkles className="h-[56%] w-[56%]" />
        </span>
      );
    default:
      return (
        <span className={`inline-grid place-items-center rounded-full bg-slate-700 text-white ${className}`} aria-hidden="true">
          <Link2 className="h-[56%] w-[56%]" />
        </span>
      );
  }
}
