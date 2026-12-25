import { defineConfig, devices } from "@playwright/test";

/**
 * Recorridos completos contra la API LOCAL (no contra MSW).
 *
 * Antes de correr:
 *   1. Backend-cronchy: `npm run db:up`, `npm run db:reset`, `npm run dev`
 *      (con CORS_ORIGINS=http://localhost:3001 en su .env).
 *   2. Aquí: `pnpm dev:setup` (usa DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD de .env.local).
 *   3. `pnpm test:e2e`.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1, // comparten la base local
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3001",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3001",
    reuseExistingServer: true,
    timeout: 180_000,
    env: { NEXT_PUBLIC_API_MOCKING: "disabled" },
  },
});
