import { defineConfig } from "vite";

// The fixtures live in app/fixtures/graphs/ (docs/decisions.md F2); the dev server may read the repo root for them.
export default defineConfig({
  base: "./",
  server: { fs: { allow: ["../.."] } },
  worker: { format: "iife" }, // a classic worker: a module worker from a blob fails on a file:// page
  build: {
    target: "es2022",
    assetsInlineLimit: 100_000_000, // everything inline: the bench ships as one HTML file (P4)
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
