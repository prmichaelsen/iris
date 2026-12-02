import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    // Playwright specs live alongside vitest tests in tests/e2e/ — exclude
    // them from vitest so they don't run with `npm test`.
    exclude: [
      '**/node_modules/**',
      'tests/e2e/**/*.spec.ts',
    ],
  },
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api/voice': {
        target: 'ws://localhost:3001',
        ws: true,
        changeOrigin: true,
      },
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
