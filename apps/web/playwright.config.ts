import { defineConfig, devices } from "@playwright/test";

// End-to-end flows (ADR-021). Run by hand with `pnpm e2e`; not part of turbo `test` or CI.
export default defineConfig({
  testDir: "e2e",
  workers: 1, // low-RAM machine (ADR-026)
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: "http://localhost:3100", trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // A production build: faster pages and less memory than the dev server.
    command: "pnpm build && pnpm start -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: true,
    timeout: 600_000,
  },
});
