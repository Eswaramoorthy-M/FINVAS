import { defineConfig } from '@playwright/test'
const url = 'http://127.0.0.1:5187'
export default defineConfig({
  testDir: 'tests/preview',
  workers: 1,
  timeout: 60000,
  outputDir: 'test-results/demo',
  use: {
    baseURL: url,
    actionTimeout: 6000,
    viewport: { width: 1440, height: 930 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5187 --strictPort',
    url,
    reuseExistingServer: false,
    env: { VITE_LOCAL_DEMO: 'true', VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '' },
  },
})
