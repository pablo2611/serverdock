import { defineConfig } from 'vite'

// The dev server forwards API calls and WebSockets to a local backend.
export default defineConfig({
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true }, '/mcp': 'http://127.0.0.1:8787' } },
})
