import { defineConfig, devices } from "@playwright/test";

/**
 * Not a test suite: a way to drive the app in a real browser while building a feature, to see it
 * work. Checks are throwaway scripts in e2e/checks/ (never committed, never run by CI), against a
 * fresh in-memory MongoDB seeded by e2e/server.mts with an owner, a manager and a staff member
 * (e2e/users.ts). Tests that stay are unit and integration tests (Vitest).
 *
 *   yarn check:app        # starts the app, runs the checks in e2e/checks/ headless
 *   yarn check:app --ui   # watch them
 */
const APP_PORT = 3108;

export default defineConfig({
  testDir: "./e2e",
  // Signing in (auth.setup.ts), then whatever checks are in e2e/checks/.
  testMatch: [/auth\.setup\.ts/, /checks\/.+\.ts$/],
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: "retain-on-failure",
    // The service worker keeps pages for offline; checks see the network unless they go offline.
    serviceWorkers: "block",
  },
  projects: [
    // Signs in as the owner once; the other projects start signed in.
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      testMatch: /checks\/.+\.ts$/,
      use: { ...devices["Desktop Chrome"], storageState: "playwright/.auth/owner.json" },
      dependencies: ["setup"],
    },
    // Staff log daily numbers from their phones: check at phone width too.
    {
      name: "mobile",
      testMatch: /checks\/.+\.ts$/,
      use: { ...devices["Pixel 7"], storageState: "playwright/.auth/owner.json" },
      dependencies: ["setup"],
    },
  ],
  webServer: {
    // e2e/server.mts starts an in-memory MongoDB, seeds one person per role, then runs the dev
    // server on it.
    command: `npx tsx e2e/server.mts -- npx next dev --port ${APP_PORT}`,
    port: APP_PORT,
    // Hides the dev-only Next.js badge, which covers the phone tab bar's More button.
    env: { PLAYWRIGHT: "1" },
    timeout: 180_000,
    reuseExistingServer: true,
  },
});
