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

export interface VendorSocialLink {
  id: string;
  vendor_id: string;
  platform: string;
  icon?: string | null;
  label: string | null;
  url: string;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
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
  className = "h-4 w-4",
}: {
  platform: string;
  icon?: string | null;
  className?: string;
}) {
  const key = (icon || platform || "link").trim().toLowerCase();

  switch (key) {
    case "instagram":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
        </svg>
      );
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
        </svg>
      );
    case "whatsapp":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
          <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
        </svg>
      );
    case "youtube":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
          <path d="m10 15 5-3-5-3v6z" />
        </svg>
      );
    case "telegram":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="m22 2-7 20-4-9-9-4Z" />
          <path d="M22 2 11 13" />
        </svg>
      );
    case "x":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
    case "linkedin":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
          <rect width="4" height="12" x="2" y="9" />
          <circle cx="4" cy="4" r="2" />
        </svg>
      );
    case "website":
      return <Globe className={className} aria-hidden="true" />;
    case "email":
      return <Mail className={className} aria-hidden="true" />;
    case "map-pin":
      return <MapPin className={className} aria-hidden="true" />;
    case "phone":
      return <Phone className={className} aria-hidden="true" />;
    case "utensils":
      return <Utensils className={className} aria-hidden="true" />;
    case "shopping-bag":
      return <ShoppingBag className={className} aria-hidden="true" />;
    case "message-circle":
      return <MessageCircle className={className} aria-hidden="true" />;
    case "star":
      return <Star className={className} aria-hidden="true" />;
    case "file-text":
      return <FileText className={className} aria-hidden="true" />;
    case "store":
      return <Store className={className} aria-hidden="true" />;
    case "sparkles":
      return <Sparkles className={className} aria-hidden="true" />;
    default:
      return <Link2 className={className} aria-hidden="true" />;
  }
}
