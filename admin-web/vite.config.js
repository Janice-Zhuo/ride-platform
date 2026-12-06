import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      '/api': 'http://localhost:8080',
      '^/dev-api/driver-car/(bind|unbind)($|[?])': 'http://localhost:8080',
    },
  },
})
