import { defineConfig } from '@playwright/test';

// Runs the production build: the API serves the built client on one port,
// against a throwaway e2e database that is migrated and re-seeded each run.
const E2E_DB = process.env.E2E_DATABASE_URL ?? 'postgresql://hims:hims@localhost:55432/hims_e2e';

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  workers: 1, // one shared database: runs must not race each other
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://localhost:4100',
    channel: 'chrome',
    headless: true,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npx vite build && cd ../server && npx prisma migrate deploy && npx tsx prisma/seed.ts --force && npx tsx src/index.ts',
    url: 'http://localhost:4100/api/health',
    timeout: 180_000,
    reuseExistingServer: false,
    env: { DATABASE_URL: E2E_DB, PORT: '4100', JWT_SECRET: 'e2e-secret-not-for-production', NODE_ENV: 'test' },
  },
});
