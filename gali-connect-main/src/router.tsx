import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

const NON_APP_PREFIXES = [
  "/store",
  "/vendor",
  "/admin",
  "/delivery",
  "/maintenance",
  "/offline",
  "/500",
  "/api",
  "/assets",
  "/icons",
  "/manifest.webmanifest",
  "/sw.js",
  "/favicon.ico",
  "/robots.txt",
  "/humans.txt",
];

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isNonMarketplacePath(pathname: string): boolean {
  return NON_APP_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

function isAppScopedPath(pathname: string): boolean {
  return pathname === "/app" || pathname.startsWith("/app/");
}

export const getRouter = () => {
  const queryClient = new QueryClient();
  let preferAppScope = false;

  const router = createRouter({
    routeTree,
    context: { queryClient },
    trailingSlash: "preserve",
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    rewrite: {
      input: ({ url }) => {
        if (isAppScopedPath(url.pathname)) {
          const stripped = url.pathname === "/app" ? "/" : url.pathname.slice(4) || "/";
          if (!isNonMarketplacePath(stripped)) {
            preferAppScope = true;
          }
          url.pathname = stripped;
          return url;
        }

        if (typeof window !== "undefined") {
          const browserInApp = isAppScopedPath(window.location.pathname);
          if (!browserInApp && !isNonMarketplacePath(url.pathname)) {
            preferAppScope = false;
          }
        }
        return url;
      },
      output: ({ url }) => {
        const useAppPrefix =
          preferAppScope ||
          (typeof window !== "undefined" && isAppScopedPath(window.location.pathname));

        if (
          useAppPrefix &&
          !isNonMarketplacePath(url.pathname) &&
          !isAppScopedPath(url.pathname)
        ) {
          url.pathname =
            url.pathname === "/"
              ? "/app/"
              : `/app${url.pathname.startsWith("/") ? url.pathname : `/${url.pathname}`}`;
        }
        return url;
      },
    },
  });

  return router;
};
