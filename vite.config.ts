/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf-8")
) as { version: string };

/**
 * The font packages call their families "Inter Variable"... The app, the themes and the
 * font picker use the usual names ("Inter"), so the suffix is removed.
 */
const usualFontNames: Plugin = {
  name: "usual-font-names",
  enforce: "pre",
  transform(code, id) {
    if (!/@fontsource-variable.*\.css/.test(id)) return null;
    return { code: code.replace(/(font-family: '[^']+) Variable'/g, "$1'"), map: null };
  },
};

const host = process.env.TAURI_DEV_HOST;

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [usualFontNames, react()],

  build: {
    // Inlined fonts (data:) are blocked by the content security policy
    assetsInlineLimit: (file: string) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined),
  },

  // Single source of truth for the app version (also read by tauri.conf.json).
  define: {
    __URANO_VERSION__: JSON.stringify(pkg.version),
  },

  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || true,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
