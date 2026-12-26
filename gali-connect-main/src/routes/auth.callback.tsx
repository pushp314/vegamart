import { useEffect, useRef, useState } from "react";
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { consumePendingAuthRedirect } from "@/context/storefront-context";
import { homePathForRole, getSafeRedirect } from "@/lib/utils";
import { toast } from "sonner";

const OAUTH_STATE_STORAGE_KEY = "vegamart_oauth_state";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

function readAndClearStoredOAuthState(): { state: string; createdAt: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY);
    sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { state?: unknown; createdAt?: unknown };
    if (typeof parsed.state === "string" && typeof parsed.createdAt === "number") {
      return { state: parsed.state, createdAt: parsed.createdAt };
    }
  } catch {
    return null;
  }
  return null;
}

export const Route = createFileRoute("/auth/callback")({
  head: () => ({ meta: [{ title: "Authenticating with Google — Vegamart" }] }),
  component: AuthCallback,
});

function AuthCallback() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/auth/callback" }) as {
    code?: string;
    state?: string;
    error?: string;
    error_description?: string;
  };
  const { googleLogin } = useAuth();
  const processedCodeRef = useRef<string | null>(null);
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const dedupeKey = search?.error ? `err:${search.error}` : search?.code || "";
    if (!dedupeKey && !search?.error) {
      readAndClearStoredOAuthState();
      setStatus("error");
      setErrorMsg("No authorization code received from Google.");
      return;
    }
    if (processedCodeRef.current === dedupeKey) return;
    processedCodeRef.current = dedupeKey;

    const handleGoogleAuth = async () => {
      const storedState = readAndClearStoredOAuthState();

      if (search?.error) {
        setStatus("error");
        setErrorMsg(
          search.error === "access_denied"
            ? "Google sign-in was cancelled."
            : search.error_description || "Google authorization was denied or failed.",
        );
        toast.error(search.error === "access_denied" ? "Google sign-in cancelled" : "Google authentication failed");
        return;
      }

      if (!search?.code) {
        setStatus("error");
        setErrorMsg("No authorization code received from Google.");
        return;
      }

      // Validate CSRF state on the client before contacting the backend
      if (!search?.state || !storedState || storedState.state !== search.state) {
        setStatus("error");
        setErrorMsg("Sign-in session check failed (invalid or missing OAuth state). Please try signing in again.");
        toast.error("OAuth state verification failed");
        return;
      }
      if (Date.now() - storedState.createdAt > OAUTH_STATE_TTL_MS) {
        setStatus("error");
        setErrorMsg("Google sign-in session expired. Please try signing in again.");
        toast.error("Google sign-in expired");
        return;
      }

      try {
        const res = await googleLogin(search.code, search.state);
        if (res.success) {
          setStatus("success");
          toast.success("Signed in with Google successfully!");
          setTimeout(() => {
            navigate({
              to: getSafeRedirect() || consumePendingAuthRedirect() || homePathForRole(res.role),
            });
          }, 800);
        } else {
          setStatus("error");
          setErrorMsg(res.message || "Failed to authenticate with Google.");
          toast.error(res.message || "Google sign in failed");
        }
      } catch {
        setStatus("error");
        setErrorMsg("Unexpected authentication error occurred.");
      }
    };

    handleGoogleAuth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.code, search.state, search.error]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-5">
      <div className="w-full max-w-sm bg-card border rounded-3xl p-8 text-center shadow-soft space-y-4">
        {status === "loading" && (
          <>
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-50 text-primary">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
            <h2 className="font-display text-lg font-bold">Authenticating with Google</h2>
            <p className="text-xs text-muted-foreground">
              Please wait while we verify your Google credentials...
            </p>
          </>
        )}

        {status === "success" && (
          <>
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h2 className="font-display text-lg font-bold">Success!</h2>
            <p className="text-xs text-muted-foreground">
              Welcome to Vegamart. Redirecting to home...
            </p>
          </>
        )}

        {status === "error" && (
          <>
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-rose-100 text-rose-600">
              <AlertCircle className="h-8 w-8" />
            </div>
            <h2 className="font-display text-lg font-bold text-destructive">
              Authentication Error
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">{errorMsg}</p>
            <button
              onClick={() => navigate({ to: "/login" })}
              className="mt-2 inline-flex w-full items-center justify-center rounded-2xl bg-primary text-primary-foreground font-bold text-xs h-11 shadow-xs hover:bg-primary/90"
            >
              Back to Sign In
            </button>
          </>
        )}
      </div>
    </div>
  );
}
