import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 2,
  timeout: 45000,
  use: {
    baseURL: 'http://127.0.0.1:5186',
    browserName: 'chromium',
    viewport: { width: 1366, height: 822 },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5186 --strictPort',
    url: 'http://127.0.0.1:5186',
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: 'https://localfixture.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_localfixture',
    },
  },
})
