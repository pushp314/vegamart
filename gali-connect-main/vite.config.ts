import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import postcss from "postcss";
import type { Plugin } from "vite";

const LEGACY_CSS_TARGETS = {
  chrome: 80 << 16,
  safari: 14 << 16,
  firefox: 78 << 16,
};

/**
 * Unwraps Tailwind v4 `@layer` blocks in source order during build so browsers
 * that do not support CSS Cascade Layers (e.g. Android Chrome / WebView < 99,
 * Safari < 15.4) still apply base, theme, and utility styles instead of
 * discarding the entire stylesheet.
 */
function unwrapCssLayersPlugin(): Plugin {
  return {
    name: "vegamart:unwrap-css-layers",
    apply: "build",
    transform(code, id) {
      if (!/\.css($|\?)/.test(id)) return null;
      if (!code.includes("@layer")) return null;
      // Ignore JS wrapper modules emitted for `?url` CSS imports
      if (/^\s*(export\s+|import\s+)/.test(code)) return null;

      const root = postcss.parse(code, { from: id });
      let changed = false;

      root.walkAtRules("layer", (rule) => {
        changed = true;
        if (rule.nodes && rule.nodes.length > 0) {
          rule.replaceWith(rule.nodes);
        } else {
          rule.remove();
        }
      });

      if (!changed) return null;
      return {
        code: root.toString(),
        map: null,
      };
    },
  };
}

export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
  plugins: [unwrapCssLayersPlugin()],
  vite: {
    css: {
      lightningcss: {
        targets: LEGACY_CSS_TARGETS,
      },
    },
    build: {
      cssTarget: ["chrome80", "safari14", "firefox78"],
    },
  },
});
