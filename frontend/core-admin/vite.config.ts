import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Port 5173 matches the core-admin redirect URI in the staff realm (STAFF_ADMIN_REDIRECT_URI).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, host: 'localhost' },
  preview: { port: 5173, strictPort: true, host: 'localhost' },
})
