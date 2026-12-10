import { defineConfig } from '@playwright/test'

// End-to-end tests against the local stack with the operator console running
// (`docker compose up -d --build --wait`). Uses the installed Google Chrome.
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.OPERATOR_URL ?? 'http://localhost:3002',
    channel: 'chrome',
    locale: 'id-ID',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
})
