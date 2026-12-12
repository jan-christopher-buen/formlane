import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { z } from 'zod'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_API_PROXY_')
  const target = z
    .url()
    .refine(
      (value) => ['http:', 'https:'].includes(new URL(value).protocol),
      'API proxy target must use HTTP or HTTPS',
    )
    .parse(env.VITE_API_PROXY_TARGET || 'http://localhost:3001')
  return {
    plugins: [react()],
    server: { proxy: { '/api': { target, changeOrigin: true } } },
    test: { environment: 'jsdom', setupFiles: './src/test-setup.ts' },
  }
})
