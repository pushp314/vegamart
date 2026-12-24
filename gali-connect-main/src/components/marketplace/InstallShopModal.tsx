import { useState } from "react";
import { Check, Copy, Download, ExternalLink, Smartphone, Store } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PwaBrowserKind, PwaInstallContext } from "@/hooks/use-pwa-install";
import { toast } from "sonner";

export function InstallShopModal({
  open,
  onClose,
  vendorName,
  vendorSlug,
  logoUrl,
  installUrl,
  canNativeInstall,
  browserKind,
  installContext,
  isIOSNonSafari,
  onNativeInstall,
}: {
  open: boolean;
  onClose: () => void;
  vendorName: string;
  vendorSlug?: string | null;
  logoUrl?: string | null;
  installUrl?: string;
  canNativeInstall: boolean;
  browserKind: PwaBrowserKind;
  installContext: PwaInstallContext;
  isIOSNonSafari?: boolean;
  onNativeInstall: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);

  const iconPreviewUrl =
    logoUrl || (vendorSlug ? `/store/${encodeURIComponent(vendorSlug)}/logo?size=192` : null);

  const handleCopyUrl = async () => {
    if (!installUrl) return;
    try {
      await navigator.clipboard.writeText(installUrl);
      setCopied(true);
      toast.success("Store install link copied!");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Please copy the URL manually from below.");
    }
  };

  const titleAndSteps = (() => {
    if (installContext === "marketplace_pwa") {
      return {
        heading: "Open in Browser to Install Separate Store App",
        steps: [
          `You are currently inside the Vegamart app. Tap "Open in Browser" or copy the link below.`,
          "Open the link in Chrome (Android / Desktop) or Safari (iPhone / iPad).",
          `Use Install / Add to Home Screen there so ${vendorName} installs with its own icon and name.`,
        ],
      };
    }

    if (installContext === "webview_or_unsupported") {
      if (isIOSNonSafari) {
        return {
          heading: "Open in Safari to Install on iPhone / iPad",
          steps: [
            "Apple iOS only supports installing Home Screen web apps from Safari.",
            "Copy the store link below and paste it into Safari.",
            `In Safari, tap Share -> Add to Home Screen to install ${vendorName}.`,
          ],
        };
      }
      return {
        heading: "Open in Supported Browser",
        steps: [
          "In-app browsers (WhatsApp, Instagram, Facebook) or this browser cannot install web apps directly.",
          "Copy the store link below and open it in Chrome, Edge, or Safari.",
          `Tap Install / Add to Home Screen to add ${vendorName} to your device.`,
        ],
      };
    }

    if (browserKind === "ios_safari") {
      return {
        heading: "Add to Home Screen Instructions",
        steps: [
          "Tap the Share icon at the bottom (or top-right) of Safari.",
          "Scroll down and tap Add to Home Screen.",
          `Tap Add to place ${vendorName} on your Home Screen.`,
        ],
      };
    }
    if (browserKind === "mac_safari") {
      return {
        heading: "Add to Dock Instructions",
        steps: [
          "In Safari, open the File menu (or click the Share button).",
          `Choose Add to Dock to install ${vendorName} as a standalone web app.`,
        ],
      };
    }
    if (browserKind === "android_other") {
      return {
        heading: "Add to Home Screen Instructions",
        steps: [
          "Open your browser menu (three-dot icon).",
          `Select Install or Add to Home screen to add ${vendorName}.`,
        ],
      };
    }
    return {
      heading: "Install from Browser Menu",
      steps: [
        "Tap the browser menu (⋮) in Chrome (or the Install icon in the address bar).",
        `Select "Add to home screen" → "Install" (or "Install app") to add ${vendorName}.`,
        "If opened inside WhatsApp or a phone browser without Install, copy the link below and open it in Google Chrome.",
      ],
    };
  })();

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="!flex !flex-col w-[calc(100vw-2rem)] max-w-md rounded-3xl border-border p-5 sm:p-6 overflow-hidden">
        <DialogHeader className="items-center text-center space-y-3 min-w-0 w-full">
          {iconPreviewUrl ? (
            <img
              src={iconPreviewUrl}
              alt={vendorName}
              className="h-16 w-16 rounded-2xl object-cover border border-border shadow-md"
            />
          ) : (
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-emerald-600 text-white shadow-md">
              <Store className="h-8 w-8" />
            </div>
          )}
          <DialogTitle className="font-display text-xl font-bold">
            Download {vendorName}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Install <strong>{vendorName}</strong> directly to your Home Screen or app launcher for
            fast standalone access with its own icon and store menu.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-2 min-w-0 w-full">
          {canNativeInstall && installContext === "browser" ? (
            <button
              type="button"
              onClick={onNativeInstall}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm py-3.5 shadow-md transition-colors"
            >
              <Download className="h-4 w-4" />
              Install {vendorName} App
            </button>
          ) : (
            <>
              <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Smartphone className="h-4 w-4 text-emerald-600" />
                  {titleAndSteps.heading}
                </div>
                <ol className="space-y-2 text-xs text-muted-foreground">
                  {titleAndSteps.steps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                        {idx + 1}
                      </span>
                      <span className="leading-snug pt-0.5">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {installUrl && (
                <div className="space-y-2 min-w-0 w-full">
                  <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 min-w-0 overflow-hidden">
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
                          <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Copy Link
                        </>
                      )}
                    </button>
                  </div>
                  {(installContext === "marketplace_pwa" ||
                    installContext === "webview_or_unsupported") && (
                    <a
                      href={installUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs py-3 shadow-sm transition-colors"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open Store Install Page in Browser
                    </a>
                  )}
                </div>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-2xl border border-border bg-card py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            Close
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
