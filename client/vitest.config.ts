import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { playwright } from '@vitest/browser-playwright'

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { include: ['react-dom/client'] },
  test: {
    include: ['src/components/**/tests/*.test.tsx', 'src/tests/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    browser: {
      enabled: true, headless: true,
      provider: playwright({ launchOptions: { channel: process.env.TEST_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined) } }),
      instances: [{ browser: 'chromium' }],
      viewport: { width: 1024, height: 768 },
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['**/tests/**'],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: {
        lines: 70,
        'src/components/**/*.tsx': { lines: 70, perFile: true },
      },
    },
  },
})
