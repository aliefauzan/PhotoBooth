import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { stripHost } from './vite-plugins/strip-host.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), stripHost()],
  server: {
    // The phone handoff only works if the phone can dial this machine, so the
    // dev server listens on the LAN, not just on localhost. It is a booth: the
    // laptop runs it, the guests' phones pick their strips up from it.
    host: true,
  },
})
