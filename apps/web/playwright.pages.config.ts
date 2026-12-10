import { defineConfig, devices } from "@playwright/test";

// Smoke for the GitHub Pages static export (ADR-029): `pnpm e2e:pages`. Builds `out/` with `pnpm build:pages` (GITHUB_PAGES=1 and the flattened segment files, ADR-031) and
// serves it under /enzi-erp-backoffice/ with a tiny Pages-like server (e2e/static-server.mjs, no dependency).
// The export build rewrites `.next`, so do not run it while `pnpm e2e`'s server is up.
const port = 3200;

export default defineConfig({
  testDir: "e2e",
  testMatch: /.*\.pages\.ts$/,
  workers: 1, // low-RAM machine (ADR-026)
  retries: 0,
  reporter: [["list"]],
  // Trailing slash: specs use relative paths ("sign-in/") so they stay under the base path.
  use: { baseURL: `http://localhost:${port}/enzi-erp-backoffice/`, trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm build:pages && node e2e/static-server.mjs out ${port} /enzi-erp-backoffice`,
    url: `http://localhost:${port}/enzi-erp-backoffice/`,
    reuseExistingServer: true,
    timeout: 600_000,
  },
});
