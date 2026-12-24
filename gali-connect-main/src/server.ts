import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

function resolveApiBaseUrl(reqUrl: URL, env: unknown): string {
  const envObj = (env as Record<string, unknown> | undefined) ?? {};
  const procEnv =
    typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
  const configured =
    (typeof envObj.VITE_API_BASE_URL === "string" ? envObj.VITE_API_BASE_URL : undefined) ||
    procEnv.VITE_API_BASE_URL;

  if (reqUrl.hostname === "vegamart.in" || reqUrl.hostname.endsWith(".vegamart.in")) {
    return "https://api.vegamart.in/api/v1";
  }
  if (configured && !configured.includes("localhost") && !configured.includes("127.0.0.1")) {
    return configured.replace(/\/+$/, "");
  }
  if (reqUrl.hostname === "localhost" || reqUrl.hostname === "127.0.0.1") {
    return (configured || "http://127.0.0.1:8081/api/v1").replace(/\/+$/, "");
  }
  return (configured || `${reqUrl.origin}/api/v1`).replace(/\/+$/, "");
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function fetchStorefrontVendor(
  apiBase: string,
  vendorSlug: string,
): Promise<{
  id: string;
  slug: string;
  business_name: string;
  logo_url?: string | null;
  status?: string;
  personal_store_enabled?: boolean;
  personal_store_eligible?: boolean;
} | null> {
  try {
    const res = await fetch(`${apiBase}/vendors/by-slug/${encodeURIComponent(vendorSlug)}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      success?: boolean;
      data?: {
        id: string;
        slug: string;
        business_name: string;
        logo_url?: string | null;
        status?: string;
        personal_store_enabled?: boolean;
        personal_store_eligible?: boolean;
      };
    };
    return json?.success && json.data ? json.data : null;
  } catch {
    return null;
  }
}

async function handleVendorManifestRequest(
  apiBase: string,
  vendorSlug: string,
  method = "GET",
): Promise<Response> {
  try {
    const res = await fetch(
      `${apiBase}/vendors/by-slug/${encodeURIComponent(vendorSlug)}/manifest.webmanifest`,
      {
        headers: { Accept: "application/manifest+json, application/json" },
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return new Response(
        method === "HEAD" ? null : JSON.stringify({ error: "Storefront manifest not available" }),
        {
          status: 404,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store, max-age=0",
          },
        },
      );
    }
    const body = method === "HEAD" ? null : await res.text();
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/manifest+json; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch {
    return new Response(
      method === "HEAD" ? null : JSON.stringify({ error: "Manifest unavailable" }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store, max-age=0",
        },
      },
    );
  }
}

async function handleVendorLogoRequest(
  reqUrl: URL,
  apiBase: string,
  vendorSlug: string,
  method = "GET",
): Promise<Response> {
  const size = reqUrl.searchParams.get("size") === "192" ? "192" : "512";
  const purpose = reqUrl.searchParams.get("purpose") === "maskable" ? "maskable" : "any";

  try {
    const res = await fetch(
      `${apiBase}/vendors/by-slug/${encodeURIComponent(vendorSlug)}/icon?size=${size}&purpose=${purpose}`,
      {
        headers: { Accept: "image/png" },
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return new Response(
        method === "HEAD" ? null : JSON.stringify({ error: "Storefront icon not available" }),
        {
          status: res.status === 404 ? 404 : 503,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store, max-age=0",
          },
        },
      );
    }
    return new Response(method === "HEAD" ? null : res.body, {
      status: 200,
      headers: {
        "Content-Type": res.headers.get("content-type") || "image/png",
        "Cache-Control": "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(
      method === "HEAD" ? null : JSON.stringify({ error: "Storefront icon unavailable" }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store, max-age=0",
        },
      },
    );
  }
}

async function rewriteStorefrontPwaHead(
  response: Response,
  apiBase: string,
  vendorSlug: string,
): Promise<Response> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return response;

  const vendor = await fetchStorefrontVendor(apiBase, vendorSlug);
  const eligible = Boolean(
    vendor &&
    String(vendor.status || "approved").toLowerCase() === "approved" &&
    (vendor.personal_store_eligible ?? vendor.personal_store_enabled),
  );
  if (!vendor || !eligible) {
    return response;
  }

  const encodedSlug = encodeURIComponent(vendor.slug || vendorSlug);
  const escapedTitle = escapeHtmlAttr(vendor.business_name);
  let html = await response.text();
  html = html.replace(
    /href="\/manifest\.webmanifest"/gi,
    `href="/store/${encodedSlug}/manifest.webmanifest"`,
  );
  html = html.replace(
    /<meta name="apple-mobile-web-app-title" content="Vegamart"\s*\/?>/gi,
    `<meta name="apple-mobile-web-app-title" content="${escapedTitle}" />`,
  );
  html = html.replace(
    /href="\/icons\/apple-touch-icon\.png"/gi,
    `href="/store/${encodedSlug}/logo?size=192"`,
  );
  html = html.replace(
    /href="\/icons\/icon-192\.png"/gi,
    `href="/store/${encodedSlug}/logo?size=192"`,
  );
  html = html.replace(
    /href="\/icons\/icon-512\.png"/gi,
    `href="/store/${encodedSlug}/logo?size=512"`,
  );
  html = html.replace(
    /href="https:\/\/vegamart\.in\/icons\/icon-512\.png"/gi,
    `href="https://vegamart.in/store/${encodedSlug}/logo?size=512"`,
  );
  html = html.replace(
    /href="\/favicon\.ico"/gi,
    `href="/store/${encodedSlug}/logo?size=192"`,
  );
  html = html.replace(
    /content="https:\/\/vegamart\.in\/icons\/icon-512\.png"/gi,
    `content="https://vegamart.in/store/${encodedSlug}/logo?size=512"`,
  );
  html = html.replace(
    /content="https:\/\/vegamart\.in\/favicon\.ico"/gi,
    `content="https://vegamart.in/store/${encodedSlug}/logo?size=512"`,
  );
  html = html.replace(
    /content="https:\/\/vegamart\.in"/gi,
    `content="https://vegamart.in/store/${encodedSlug}/"`,
  );
  html = html.replace(
    /<meta property="og:title" content="Vegamart[^"]*"\s*\/?>/gi,
    `<meta property="og:title" content="${escapedTitle}" />`,
  );
  html = html.replace(
    /<meta property="og:site_name" content="Vegamart"\s*\/?>/gi,
    `<meta property="og:site_name" content="${escapedTitle}" />`,
  );
  html = html.replace(
    /<meta name="twitter:title" content="Vegamart"\s*\/?>/gi,
    `<meta name="twitter:title" content="${escapedTitle}" />`,
  );

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const reqUrl = new URL(request.url);
      const apiBase = resolveApiBaseUrl(reqUrl, env);

      const isGetOrHead = request.method === "GET" || request.method === "HEAD";
      const manifestMatch = reqUrl.pathname.match(/^\/store\/([^/]+)\/manifest\.webmanifest$/);
      if (manifestMatch?.[1] && isGetOrHead) {
        const slug = safeDecodeURIComponent(manifestMatch[1]);
        if (!slug) {
          return new Response(JSON.stringify({ error: "Invalid store slug" }), {
            status: 400,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          });
        }
        return await handleVendorManifestRequest(apiBase, slug, request.method);
      }

      const logoMatch = reqUrl.pathname.match(/^\/store\/([^/]+)\/logo$/);
      if (logoMatch?.[1] && isGetOrHead) {
        const slug = safeDecodeURIComponent(logoMatch[1]);
        if (!slug) {
          return new Response(JSON.stringify({ error: "Invalid store slug" }), {
            status: 400,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          });
        }
        return await handleVendorLogoRequest(reqUrl, apiBase, slug, request.method);
      }

      // Normalize bare `/store/:slug` -> `/store/:slug/` when storefront is active so
      // browser URL matches manifest scope `/store/:slug/` cleanly.
      const bareStoreMatch = reqUrl.pathname.match(/^\/store\/([^/]+)$/);
      if (bareStoreMatch?.[1] && request.method === "GET") {
        const slug = safeDecodeURIComponent(bareStoreMatch[1]);
        if (!slug) {
          return new Response(JSON.stringify({ error: "Invalid store slug" }), {
            status: 400,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          });
        }
        const vendor = await fetchStorefrontVendor(apiBase, slug);
        const eligible = Boolean(
          vendor &&
          String(vendor.status || "approved").toLowerCase() === "approved" &&
          (vendor.personal_store_eligible ?? vendor.personal_store_enabled),
        );
        if (eligible) {
          return new Response(null, {
            status: 302,
            headers: {
              Location: `/store/${encodeURIComponent(slug)}/${reqUrl.search}`,
            },
          });
        }
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);

      const storePageMatch = reqUrl.pathname.match(/^\/store\/([^/]+)/);
      if (storePageMatch?.[1] && request.method === "GET" && normalized.status < 400) {
        const slug = safeDecodeURIComponent(storePageMatch[1]);
        if (slug) {
          return await rewriteStorefrontPwaHead(normalized, apiBase, slug);
        }
      }

      return normalized;
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
