import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Builds cloud/splice.ts into one Node script (cloud/dist/splice.mjs) that
// reuses the app's own rally and shot code from src/lib.
export default defineConfig({
  resolve: {
    alias: { '@mediapipe/tasks-vision': fileURLToPath(new URL('./stubs/tasks-vision.ts', import.meta.url)) },
  },
  define: { 'import.meta.env.BASE_URL': '"./"' },
  build: {
    ssr: fileURLToPath(new URL('./splice.ts', import.meta.url)),
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    target: 'node18',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'splice.mjs', format: 'es' } },
  },
})
