import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    strictPort: true,
    headers: { 'Referrer-Policy': 'no-referrer-when-downgrade' },
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
})
