import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3001);
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  // A test that only passes the second time hides a problem.
  retries: 0,
  reporter: isCI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    // The language of the dashboard is French, and of these tests English.
    storageState: "./tests/e2e/english.json",
    trace: isCI ? "retain-on-failure" : "off",
  },
  // In CI, the build that was checked rather than the development server, and
  // never a server that is already there.
  webServer: {
    command: `npm run ${isCI ? "start" : "dev"} -- --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
