import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3456",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "npx.cmd tsx server/src/index.ts",
      url: "http://localhost:4456/health",
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        PORT: "4456",
        CORS_ORIGIN: "http://localhost:3456,http://127.0.0.1:3456",
      },
    },
    {
      command: "npx.cmd --workspace=web next dev -p 3456",
      url: "http://localhost:3456",
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: "http://localhost:4456",
        TWIGGY_MCP_URL: "http://localhost:4456/mcp",
        NEXT_DIST_DIR: ".next-e2e",
      },
    },
  ],
});
