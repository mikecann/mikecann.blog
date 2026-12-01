import { defineConfig } from "@playwright/test";
import path from "node:path";
import type { FlowOptions } from "./flow";
import { FAKE_CONVEX_SITE_URL, FAKE_CONVEX_URL } from "./site";

// Flow tests: the real built site, served by the real Worker (`wrangler dev`), one journey per
// test. Nothing leaves the machine: site.ts blocks every request that isn't to the local server,
// and answers search (Algolia) and email signups (Convex) with stubs. FLOW_CAPTURE_DIR turns on a
// screenshot at every step.
const port = Number(process.env.FLOWS_PORT ?? 8797);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig<FlowOptions>({
  testDir: ".",
  testMatch: "**/*.flow.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir: "../../test-results/flows",
  reporter: [
    [process.env.CI ? "line" : "list"],
    ["html", { open: "never", outputFolder: "../../playwright-report/flows" }],
  ],
  globalSetup: "./global-setup.ts",
  globalTeardown: "./global-teardown.ts",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        browserName: "chromium",
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
        flowDevice: "desktop",
      },
    },
    {
      name: "phone",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        flowDevice: "phone",
      },
    },
  ],
  webServer: {
    // A fresh build each run, pointed at a Convex URL that doesn't exist, so a stub the tests
    // forget can't reach the real deployment. FLOWS_SKIP_BUILD=1 reuses the last one.
    command: `${process.env.FLOWS_SKIP_BUILD ? "" : "bun run build && "}bunx wrangler dev --ip 127.0.0.1 --port ${port} --show-interactive-dev-session=false`,
    cwd: path.resolve(__dirname, "../.."),
    env: {
      NEXT_PUBLIC_CONVEX_URL: FAKE_CONVEX_URL,
      NEXT_PUBLIC_CONVEX_SITE_URL: FAKE_CONVEX_SITE_URL,
      NEXT_PUBLIC_ASSET_BASE_URL: "",
      NEXT_PUBLIC_POSTHOG_KEY: "",
      DEPLOY_ENV: "",
    },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 15 * 60_000,
  },
});
