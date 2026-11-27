import { defineConfig } from 'vite'

export default defineConfig({
  resolve: { preserveSymlinks: true },
  esbuild: { jsx: 'automatic' }
})
