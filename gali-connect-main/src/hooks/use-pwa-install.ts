import { useEffect, useState, useCallback } from "react";

const DISMISS_KEY = "lg_install_dismissed_at";
const DISMISS_DAYS = 7;
const LAUNCH_SESSION_KEY = "vegamart_pwa_launch_v1";
const INSTALLED_STORES_KEY = "vegamart_installed_stores_v1";

type BIPEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

interface PwaLaunchRecord {
  mode: "marketplace" | "vendor" | "browser";
  slug: string | null;
}

function readInstalledStoresSet(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(INSTALLED_STORES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((s): s is string => typeof s === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function markStoreInstalledInStorage(manifestHref?: string | null): void {
  if (typeof window === "undefined" || !manifestHref) return;
  const match = normalizeManifestPath(manifestHref).match(/^\/store\/([^/]+)\/manifest\.webmanifest$/);
  if (!match?.[1]) return;
  let slug = match[1];
  try {
    slug = decodeURIComponent(match[1]);
  } catch {
    // Keep raw token if malformed
  }
  try {
    const current = readInstalledStoresSet();
    current.add(slug);
    window.localStorage.setItem(INSTALLED_STORES_KEY, JSON.stringify([...current]));
  } catch {
    // Ignore storage quota errors
  }
}

function extractStoreSlugFromPath(pathname: string): string | null {
  const m = pathname.match(/^\/store\/([^/]+)/);
  if (!m?.[1]) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

function readOrInitLaunchRecord(standalone: boolean): PwaLaunchRecord {
  if (typeof window === "undefined") return { mode: "browser", slug: null };
  if (!standalone) return { mode: "browser", slug: null };

  try {
    const existingRaw = window.sessionStorage.getItem(LAUNCH_SESSION_KEY);
    if (existingRaw) {
      const parsed = JSON.parse(existingRaw) as Partial<PwaLaunchRecord>;
      if (parsed && (parsed.mode === "marketplace" || parsed.mode === "vendor")) {
        return { mode: parsed.mode, slug: typeof parsed.slug === "string" ? parsed.slug : null };
      }
    }

    const pathname = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    const storeSlug = extractStoreSlugFromPath(pathname);
    const isInstallFlow = params.has("install");

    // If the standalone window opened on /, /app/, /vendors/..., or with ?install=1,
    // lock this standalone session to marketplace mode so navigating into a vendor
    // storefront NEVER disguises it as an installed vendor PWA.
    let record: PwaLaunchRecord;
    if (storeSlug && !isInstallFlow && pathname.startsWith("/store/")) {
      const installedStores = readInstalledStoresSet();
      const verifiedByParam = params.get("pwa") === "vendor";
      const verifiedByHistory = installedStores.has(storeSlug);
      record =
        verifiedByParam || verifiedByHistory
          ? { mode: "vendor", slug: storeSlug }
          : { mode: "marketplace", slug: null };
    } else {
      record = { mode: "marketplace", slug: null };
    }

    window.sessionStorage.setItem(LAUNCH_SESSION_KEY, JSON.stringify(record));
    return record;
  } catch {
    return { mode: "marketplace", slug: null };
  }
}

export type PwaBrowserKind =
  "chromium" | "ios_safari" | "mac_safari" | "android_other" | "unsupported";

export type PwaInstallContext =
  "browser" | "marketplace_pwa" | "installed_vendor_pwa" | "webview_or_unsupported";

interface ScopedDeferredPrompt {
  event: BIPEvent;
  manifestHref: string;
}

let deferredPromptEntry: ScopedDeferredPrompt | null = null;
let initialDocumentManifestHref: string | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  listeners.forEach((l) => l());
};

export function readActiveManifestHref(): string {
  if (typeof document === "undefined") return "/manifest.webmanifest";
  return (
    document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href") ||
    "/manifest.webmanifest"
  );
}

function normalizeManifestPath(href?: string | null): string {
  if (!href) return "/manifest.webmanifest";
  if (typeof window === "undefined") return href;
  try {
    return new URL(href, window.location.origin).pathname;
  } catch {
    return href;
  }
}

if (typeof window !== "undefined") {
  initialDocumentManifestHref = readActiveManifestHref();

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPromptEntry = {
      event: e as BIPEvent,
      manifestHref: readActiveManifestHref(),
    };
    emit();
  });

  window.addEventListener("appinstalled", () => {
    markStoreInstalledInStorage(readActiveManifestHref());
    deferredPromptEntry = null;
    emit();
  });
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
  );
}

function isIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

function isIOSNonSafariBrowser(): boolean {
  if (!isIOSDevice() || typeof navigator === "undefined") return false;
  return /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(navigator.userAgent);
}

function isIOSPwa(): boolean {
  if (!isIOSDevice() || typeof navigator === "undefined") return false;
  return !isIOSNonSafariBrowser() && !isInAppWebView(navigator.userAgent);
}

function isInAppWebView(ua: string): boolean {
  return (
    /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|MicroMessenger|Snapchat|Twitter|GSA\/|; wv\)/i.test(
      ua,
    ) ||
    (/Android/i.test(ua) && /\bVersion\/\d+\.\d+\b/i.test(ua) && !/Chrome\//i.test(ua))
  );
}

function isSecureInstallContext(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.isSecureContext ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1"
  );
}

function detectBrowserKind(): PwaBrowserKind {
  if (typeof navigator === "undefined") return "unsupported";
  if (!isSecureInstallContext()) return "unsupported";

  const ua = navigator.userAgent;

  if (isInAppWebView(ua)) {
    return "unsupported";
  }

  if (isIOSDevice()) {
    return isIOSNonSafariBrowser() ? "unsupported" : "ios_safari";
  }

  // OEM Android browsers often include `Chrome/` in UA but do not support beforeinstallprompt
  if (
    /MiuiBrowser|VivoBrowser|HeyTapBrowser|OppoBrowser|RealmeBrowser|ColorOS|UCBrowser/i.test(
      ua,
    )
  ) {
    return "android_other";
  }

  // Chromium desktop/Android browsers (Chrome, Edge, Brave, Samsung Internet, Opera)
  if (/Chrome\/|Chromium\/|Edg\/|EdgA\/|SamsungBrowser\/|OPR\//i.test(ua)) {
    return "chromium";
  }

  // macOS Safari (supports File -> Add to Dock on macOS Sonoma+)
  if (/Macintosh/i.test(ua) && /Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) {
    return "mac_safari";
  }

  // Firefox Android supports Add to Home screen / Install
  if (/Android/i.test(ua) && /Firefox\//i.test(ua)) {
    return "android_other";
  }

  return "unsupported";
}

export interface UsePwaInstallOptions {
  /**
   * Expected `<link rel="manifest">` href for this surface (e.g.
   * `/store/my-shop/manifest.webmanifest`). Prevents reusing a stale deferred
   * install prompt captured on another manifest (such as the main Vegamart PWA).
   */
  expectedManifestHref?: string;
  /**
   * True when currently rendering inside the target vendor's storefront route.
   */
  isVendorStorefrontContext?: boolean;
}

export function usePwaInstall(options?: UsePwaInstallOptions) {
  const expectedManifestHref = options?.expectedManifestHref;
  const isVendorStorefrontContext = Boolean(options?.isVendorStorefrontContext);

  const [deferred, setDeferred] = useState<ScopedDeferredPrompt | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isIOSNonSafari, setIsIOSNonSafari] = useState(false);
  const [browserKind, setBrowserKind] = useState<PwaBrowserKind>("unsupported");
  const [activeManifestHref, setActiveManifestHref] = useState<string>("/manifest.webmanifest");
  const [isDismissed, setIsDismissed] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [promptCheckSettled, setPromptCheckSettled] = useState(false);
  const [launchRecord, setLaunchRecord] = useState<PwaLaunchRecord>({ mode: "browser", slug: null });
  const [relatedInstalledStore, setRelatedInstalledStore] = useState(false);

  useEffect(() => {
    setMounted(true);
    setIsAndroid(typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent));
    setDeferred(deferredPromptEntry);
    const isStandaloneNow = isStandalonePwa();
    setStandalone(isStandaloneNow);
    setLaunchRecord(readOrInitLaunchRecord(isStandaloneNow));
    setIsIOS(isIOSPwa());
    setIsIOSNonSafari(isIOSNonSafariBrowser());
    const detected = detectBrowserKind();
    setBrowserKind(detected);
    const currentManifest = readActiveManifestHref();
    if (!initialDocumentManifestHref) {
      initialDocumentManifestHref = currentManifest;
    }
    setActiveManifestHref(currentManifest);

    if (detected !== "chromium" || deferredPromptEntry) {
      setPromptCheckSettled(true);
    }
    const settleTimer =
      detected === "chromium" && !deferredPromptEntry
        ? window.setTimeout(() => setPromptCheckSettled(true), 2500)
        : null;

    const navAny = navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<Array<{ id?: string; url?: string; platform?: string }>>;
    };
    if (typeof navAny.getInstalledRelatedApps === "function" && expectedManifestHref) {
      const targetSlug = extractStoreSlugFromPath(normalizeManifestPath(expectedManifestHref));
      navAny
        .getInstalledRelatedApps()
        .then((apps) => {
          if (!Array.isArray(apps)) return;
          const matched = apps.some((a) => {
            const urlOrId = `${a.url || ""} ${a.id || ""}`;
            return Boolean(targetSlug && urlOrId.includes(`/store/${targetSlug}/`));
          });
          setRelatedInstalledStore(matched);
        })
        .catch(() => {});
    }

    const sync = () => {
      setDeferred(deferredPromptEntry);
      setActiveManifestHref(readActiveManifestHref());
      if (deferredPromptEntry) {
        setPromptCheckSettled(true);
      }
    };
    listeners.add(sync);

    const manifestObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            const nextManifest = readActiveManifestHref();
            setActiveManifestHref(nextManifest);
            if (
              deferredPromptEntry &&
              normalizeManifestPath(deferredPromptEntry.manifestHref) !==
                normalizeManifestPath(nextManifest)
            ) {
              deferredPromptEntry = null;
              setDeferred(null);
            }
          })
        : null;

    if (manifestObserver && typeof document !== "undefined") {
      manifestObserver.observe(document.head, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href"],
      });
    }

    const checkDismissed = () => {
      const dismissed = Number(localStorage.getItem(DISMISS_KEY) || 0);
      setIsDismissed(Boolean(dismissed && Date.now() - dismissed < DISMISS_DAYS * 86400000));
    };
    checkDismissed();
    window.addEventListener("pwa_dismissed", checkDismissed);

    return () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      listeners.delete(sync);
      manifestObserver?.disconnect();
      window.removeEventListener("pwa_dismissed", checkDismissed);
    };
  }, []);

  const normalizedDeferredPath = deferred ? normalizeManifestPath(deferred.manifestHref) : null;
  const normalizedExpectedPath = expectedManifestHref
    ? normalizeManifestPath(expectedManifestHref)
    : null;
  const normalizedActivePath = normalizeManifestPath(activeManifestHref);

  const promptMatchesManifest = Boolean(
    deferred &&
    (!normalizedExpectedPath || normalizedDeferredPath === normalizedExpectedPath) &&
    normalizedDeferredPath === normalizedActivePath,
  );

  const install = async (): Promise<"accepted" | "dismissed" | null> => {
    const entry = deferredPromptEntry;
    if (!entry) return null;
    if (
      normalizedExpectedPath &&
      normalizeManifestPath(entry.manifestHref) !== normalizedExpectedPath
    ) {
      deferredPromptEntry = null;
      emit();
      return null;
    }
    await entry.event.prompt();
    const res = await entry.event.userChoice;
    if (res.outcome === "accepted") {
      markStoreInstalledInStorage(entry.manifestHref);
    }
    deferredPromptEntry = null;
    emit();
    return res.outcome;
  };

  const canInstall = promptMatchesManifest;
  const isInstallSupported =
    mounted && !standalone && (canInstall || browserKind !== "unsupported");

  const expectedStoreSlug = normalizedExpectedPath
    ? extractStoreSlugFromPath(normalizedExpectedPath)
    : null;
  const isVerifiedInstalledVendorWindow = Boolean(
    standalone &&
    isVendorStorefrontContext &&
    expectedStoreSlug &&
    ((launchRecord.mode === "vendor" && launchRecord.slug === expectedStoreSlug) ||
      relatedInstalledStore),
  );

  const installContext: PwaInstallContext = standalone
    ? isVerifiedInstalledVendorWindow
      ? "installed_vendor_pwa"
      : "marketplace_pwa"
    : browserKind === "unsupported" && !canInstall
      ? "webview_or_unsupported"
      : "browser";

  const needsFullPageEntry = Boolean(
    mounted &&
    !standalone &&
    normalizedExpectedPath &&
    !canInstall &&
    browserKind === "chromium" &&
    normalizeManifestPath(initialDocumentManifestHref) !== normalizedExpectedPath,
  );

  const dismiss = useCallback(() => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setIsDismissed(true);
    window.dispatchEvent(new Event("pwa_dismissed"));
  }, []);

  return {
    mounted,
    canInstall,
    isIOS,
    isIOSNonSafari,
    isAndroid,
    browserKind,
    installContext,
    needsFullPageEntry,
    promptCheckSettled,
    isInstallSupported,
    isStandalone: standalone,
    showInstallOption: mounted && !standalone && (canInstall || isIOS),
    isDismissed: mounted ? isDismissed : true,
    install,
    dismiss,
  };
}
