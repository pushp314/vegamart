import { useState } from "react";
import { Check, Copy, Download, ExternalLink, Loader2, Smartphone, Store } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PwaBrowserKind, PwaInstallContext } from "@/hooks/use-pwa-install";
import { toast } from "sonner";

function buildAndroidChromeIntentUrl(installUrl?: string): string | null {
  if (!installUrl) return null;
  try {
    const parsed = new URL(installUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const scheme = parsed.protocol.replace(":", "");
    const pathAndQuery = `${parsed.host}${parsed.pathname}${parsed.search}`;
    return `intent://${pathAndQuery}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(installUrl)};end`;
  } catch {
    return null;
  }
}

export function InstallShopModal({
  open,
  onClose,
  vendorName,
  vendorSlug,
  logoUrl,
  installUrl,
  canNativeInstall,
  awaitingNativePrompt = false,
  browserKind,
  installContext,
  isIOSNonSafari,
  isAndroid = false,
  onNativeInstall,
}: {
  open: boolean;
  onClose: () => void;
  vendorName: string;
  vendorSlug?: string | null;
  logoUrl?: string | null;
  installUrl?: string;
  canNativeInstall: boolean;
  awaitingNativePrompt?: boolean;
  browserKind: PwaBrowserKind;
  installContext: PwaInstallContext;
  isIOSNonSafari?: boolean;
  isAndroid?: boolean;
  onNativeInstall: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);

  const iconPreviewUrl =
    logoUrl || (vendorSlug ? `/store/${encodeURIComponent(vendorSlug)}/logo?size=192` : null);
  const chromeIntentUrl = isAndroid ? buildAndroidChromeIntentUrl(installUrl) : null;

  const handleCopyUrl = async () => {
    if (!installUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(installUrl);
      } else {
        throw new Error("Clipboard API unavailable");
      }
      setCopied(true);
      toast.success("Store install link copied!");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = installUrl;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) {
          setCopied(true);
          toast.success("Store install link copied!");
          setTimeout(() => setCopied(false), 2000);
          return;
        }
      } catch {
        // Ignore fallback failure
      }
      toast.error("Please copy the URL manually from below.");
    }
  };

  const titleAndSteps = (() => {
    if (installContext === "marketplace_pwa") {
      return {
        heading: "Open in Browser to Install",
        steps: [
          `Tap "Open in Browser" below so ${vendorName} installs with its own icon.`,
          "Confirm Install when your browser prompts you.",
        ],
      };
    }

    if (installContext === "webview_or_unsupported") {
      if (isIOSNonSafari) {
        return {
          heading: "Open in Safari to Install",
          steps: [
            "Copy the store link below and open it in Safari.",
            `Tap Share → Add to Home Screen to install ${vendorName}.`,
          ],
        };
      }
      return {
        heading: isAndroid ? "Open in Chrome to Install" : "Open in Supported Browser",
        steps: isAndroid
          ? [
              `Tap "Open in Chrome" below, or copy the link to Chrome.`,
              `Tap Install when prompted to add ${vendorName} to your Home Screen.`,
            ]
          : [
              "Copy the store link below and open it in Chrome, Edge, or Safari.",
              `Select Install / Add to Home Screen for ${vendorName}.`,
            ],
      };
    }

    if (browserKind === "ios_safari") {
      return {
        heading: "Add to Home Screen",
        steps: [
          "Tap the Share button in Safari.",
          `Choose Add to Home Screen to install ${vendorName}.`,
        ],
      };
    }
    if (browserKind === "mac_safari") {
      return {
        heading: "Add to Dock",
        steps: [`Open Safari File → Add to Dock to install ${vendorName}.`],
      };
    }
    if (browserKind === "android_other") {
      return {
        heading: isAndroid ? "Open in Chrome or Browser Menu" : "Add to Home Screen",
        steps: isAndroid
          ? [
              `Tap "Open in Chrome" below for 1-tap install, or use this browser's menu (⋮ / ≡) → Add to Home screen.`,
            ]
          : ["Open your browser menu → Install or Add to Home screen."],
      };
    }
    return {
      heading: "Install from Google Chrome",
      steps: [
        "Tap Chrome's menu (⋮) in the top-right corner.",
        `Tap "Install app" (or "Add to home screen" → "Install") to install ${vendorName} as a standalone app.`,
        `If Chrome only shows "Create shortcut" (without "Install"), your device will create a browser shortcut instead—or ${vendorName} is already installed on your Home Screen.`,
      ],
    };
  })();

  const isNativeReady = canNativeInstall && installContext === "browser";
  const showOpenExternal =
    installContext === "marketplace_pwa" ||
    installContext === "webview_or_unsupported" ||
    browserKind === "android_other";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="!flex !flex-col w-[calc(100vw-2rem)] max-w-sm rounded-3xl border-border p-5 sm:p-6 overflow-hidden">
        <DialogHeader className="items-center text-center space-y-2.5 min-w-0 w-full">
          {iconPreviewUrl ? (
            <img
              src={iconPreviewUrl}
              alt={vendorName}
              className="h-14 w-14 rounded-2xl object-cover border border-border shadow-md"
            />
          ) : (
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-emerald-600 text-white shadow-md">
              <Store className="h-7 w-7" />
            </div>
          )}
          <DialogTitle className="font-display text-lg font-bold">
            {isNativeReady ? `Install ${vendorName}` : `Get ${vendorName} App`}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Add <strong>{vendorName}</strong> to your Home Screen for instant access.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 pt-1 min-w-0 w-full">
          {awaitingNativePrompt && !isNativeReady ? (
            <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-border bg-muted/30 p-5 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
              <p className="text-xs font-semibold text-muted-foreground">
                Preparing store app installer...
              </p>
            </div>
          ) : isNativeReady ? (
            <button
              type="button"
              onClick={onNativeInstall}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm py-3.5 shadow-md transition-colors"
            >
              <Download className="h-4 w-4" />
              Install {vendorName}
            </button>
          ) : (
            <>
              {showOpenExternal && (chromeIntentUrl || installUrl) && (
                <a
                  href={chromeIntentUrl || installUrl}
                  target={chromeIntentUrl ? undefined : "_blank"}
                  rel={chromeIntentUrl ? undefined : "noopener noreferrer"}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm py-3 shadow-md transition-colors"
                >
                  <ExternalLink className="h-4 w-4" />
                  {chromeIntentUrl ? "Open in Chrome to Install" : "Open Store Install Page"}
                </a>
              )}

              <div className="rounded-2xl border border-border bg-muted/40 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Smartphone className="h-3.5 w-3.5 text-emerald-600" />
                  {titleAndSteps.heading}
                </div>
                <ol className="space-y-1.5 text-xs text-muted-foreground">
                  {titleAndSteps.steps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-black mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="leading-snug">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {installUrl && (
                <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-1.5 min-w-0 overflow-hidden">
                  <span className="text-[11px] font-mono text-muted-foreground truncate flex-1 min-w-0">
                    {installUrl}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1 rounded-lg bg-background border border-border px-2.5 py-1 text-[11px] font-bold hover:bg-muted shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy Link
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-2xl border border-border bg-card py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            Not now
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
