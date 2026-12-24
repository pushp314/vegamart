import { Fragment } from "react";
import {
  getSocialPlatformMeta,
  sanitizeSafeSocialHref,
  SocialPlatformIcon,
  type SocialLinkRecord,
} from "@/lib/social-platforms";

/**
 * Compact full-color social icon strip matching the VegaMart storefront UI:
 * soft mint rounded container with brand icons separated by subtle vertical dividers.
 */
export function SocialLinksBar({
  links,
  ariaLabel = "Social media links",
  className = "",
}: {
  links: SocialLinkRecord[];
  ariaLabel?: string;
  className?: string;
}) {
  const activeLinks = links
    .filter(
      (link) =>
        link.is_active !== false && sanitizeSafeSocialHref(link.url, link.platform) !== null,
    )
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  if (activeLinks.length === 0) return null;

  return (
    <div
      aria-label={ariaLabel}
      className={`rounded-full border border-emerald-500/20 bg-emerald-50/85 dark:bg-emerald-950/35 px-3 sm:px-5 py-2.5 shadow-2xs overflow-x-auto no-scrollbar ${className}`}
    >
      <div className="flex items-center justify-center min-w-max mx-auto gap-1 sm:gap-1.5">
        {activeLinks.map((link, idx) => {
          const meta = getSocialPlatformMeta(link.platform);
          const href = sanitizeSafeSocialHref(link.url, link.platform);
          if (!href) return null;
          const displayLabel = link.label?.trim() || meta.name;

          return (
            <Fragment key={link.id}>
              {idx > 0 && (
                <span
                  aria-hidden="true"
                  className="mx-1 sm:mx-2 h-4 w-px bg-emerald-900/15 dark:bg-white/15 shrink-0"
                />
              )}
              <a
                href={href}
                target={href.startsWith("mailto:") ? undefined : "_blank"}
                rel={href.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                title={displayLabel}
                aria-label={displayLabel}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <SocialPlatformIcon
                  platform={link.platform}
                  icon={link.icon}
                  className="h-6 w-6 shrink-0"
                />
              </a>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
