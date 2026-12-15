import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: './test/global-setup.ts',
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://hims:hims@localhost:55432/hims_test',
      JWT_SECRET: 'test-secret-not-for-production',
      NODE_ENV: 'test',
    },
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
