import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The 3D chunk (three.js) is ~960 kB but only loads when 3D is opened; the
  // main bundle must stay well under this.
  build: { chunkSizeWarningLimit: 1000 },
})
