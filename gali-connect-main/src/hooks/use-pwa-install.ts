import { useEffect, useState, useCallback } from "react";

const DISMISS_KEY = "lg_install_dismissed_at";
const DISMISS_DAYS = 7;

type BIPEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type PwaBrowserKind =
  | "chromium"
  | "ios_safari"
  | "mac_safari"
  | "android_other"
  | "unsupported";

let deferredInstallPrompt: BIPEvent | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  listeners.forEach((l) => l());
};

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BIPEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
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

function isIOSPwa(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) && !/CriOS|FxiOS/i.test(navigator.userAgent);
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
  if (isIOSPwa()) return "ios_safari";

  // In-app WebViews cannot install PWAs reliably
  if (/FBAN|FBAV|Instagram|Line\/|MicroMessenger/i.test(ua)) {
    return "unsupported";
  }

  // Chromium desktop/Android browsers (Chrome, Edge, Brave, Samsung Internet, Opera)
  if (/Chrome\/|Chromium\/|Edg\/|EdgA\/|SamsungBrowser\/|OPR\//i.test(ua)) {
    return "chromium";
  }

  // macOS Safari (supports File -> Add to Dock on macOS Sonoma+)
  if (/Macintosh/i.test(ua) && /Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) {
    return "mac_safari";
  }

  // Other Android browsers (Firefox Android supports Add to Home screen / Install)
  if (/Android/i.test(ua) && /Firefox\//i.test(ua)) {
    return "android_other";
  }

  return "unsupported";
}

export function usePwaInstall() {
  const [deferred, setDeferred] = useState<BIPEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [browserKind, setBrowserKind] = useState<PwaBrowserKind>("unsupported");
  const [isDismissed, setIsDismissed] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setDeferred(deferredInstallPrompt);
    setStandalone(isStandalonePwa());
    setIsIOS(isIOSPwa());
    setBrowserKind(detectBrowserKind());

    const sync = () => setDeferred(deferredInstallPrompt);
    listeners.add(sync);
    const checkDismissed = () => {
      const dismissed = Number(localStorage.getItem(DISMISS_KEY) || 0);
      setIsDismissed(Boolean(dismissed && Date.now() - dismissed < DISMISS_DAYS * 86400000));
    };
    checkDismissed();
    window.addEventListener("pwa_dismissed", checkDismissed);

    return () => {
      listeners.delete(sync);
      window.removeEventListener("pwa_dismissed", checkDismissed);
    };
  }, []);

  const install = async (): Promise<"accepted" | "dismissed" | null> => {
    const prompt = deferredInstallPrompt;
    if (!prompt) return null;
    await prompt.prompt();
    const res = await prompt.userChoice;
    deferredInstallPrompt = null;
    emit();
    return res.outcome;
  };

  const canInstall = Boolean(deferred);
  const isInstallSupported = mounted && !standalone && (canInstall || browserKind !== "unsupported");

  const dismiss = useCallback(() => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setIsDismissed(true);
    window.dispatchEvent(new Event("pwa_dismissed"));
  }, []);

  return {
    mounted,
    canInstall,
    isIOS,
    browserKind,
    isInstallSupported,
    isStandalone: standalone,
    showInstallOption: mounted && !standalone && (canInstall || isIOS),
    isDismissed: mounted ? isDismissed : true,
    install,
    dismiss,
  };
}
