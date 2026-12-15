import { defineConfig } from "astro/config";

// Canonical origin. Override at build time if it ever changes.
// PUBLIC_SITE_URL=https://payil.brn.co.in npm run build
const site = process.env.PUBLIC_SITE_URL || "https://payil.brn.co.in";

export default defineConfig({
  site,
  output: "static",
  trailingSlash: "always",
  compressHTML: true,
  build: {
    format: "directory",
    inlineStylesheets: "always",
    assets: "assets",
  },
});
