import { Download, Smartphone, Store } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PwaBrowserKind } from "@/hooks/use-pwa-install";

export function InstallShopModal({
  open,
  onClose,
  vendorName,
  logoUrl,
  canNativeInstall,
  browserKind,
  onNativeInstall,
}: {
  open: boolean;
  onClose: () => void;
  vendorName: string;
  logoUrl?: string | null;
  canNativeInstall: boolean;
  browserKind: PwaBrowserKind;
  onNativeInstall: () => Promise<void>;
}) {
  const steps: string[] = (() => {
    if (browserKind === "ios_safari") {
      return [
        "Tap the Share icon at the bottom (or top-right) of Safari.",
        "Scroll down and tap Add to Home Screen.",
        `Tap Add to place ${vendorName} on your Home Screen.`,
      ];
    }
    if (browserKind === "mac_safari") {
      return [
        "In Safari, open the File menu (or click the Share button).",
        `Choose Add to Dock to install ${vendorName} as a standalone web app.`,
      ];
    }
    if (browserKind === "android_other") {
      return [
        "Open your browser menu (three-dot icon).",
        `Select Install or Add to Home screen to add ${vendorName}.`,
      ];
    }
    return [
      "Open your browser menu (⋮) or look for the Install icon in the address bar.",
      `Select Install app / Add to Home screen to install ${vendorName}.`,
    ];
  })();

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="rounded-3xl max-w-md border-border">
        <DialogHeader className="items-center text-center space-y-3">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={vendorName}
              className="h-16 w-16 rounded-2xl object-cover border border-border shadow-md"
            />
          ) : (
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-emerald-600 text-white shadow-md">
              <Store className="h-8 w-8" />
            </div>
          )}
          <DialogTitle className="font-display text-xl font-bold">
            Install {vendorName}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Add <strong>{vendorName}</strong> directly to your Home Screen or app launcher for fast
            standalone access. Runs as a lightweight web app directly in your browser.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {canNativeInstall ? (
            <button
              type="button"
              onClick={onNativeInstall}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm py-3.5 shadow-md transition-colors"
            >
              <Download className="h-4 w-4" />
              Install {vendorName} App
            </button>
          ) : (
            <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Smartphone className="h-4 w-4 text-emerald-600" />
                Add to Home Screen Instructions
              </div>
              <ol className="space-y-2 text-xs text-muted-foreground">
                {steps.map((step, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                      {idx + 1}
                    </span>
                    <span className="leading-snug pt-0.5">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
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
