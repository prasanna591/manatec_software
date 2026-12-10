import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Security headers for the dev server. Production deployment should
    // configure these at the reverse proxy (nginx/traefik/cloudflare).
    // NOTE: Dev CSP allows unsafe-inline for Vite HMR and React DevTools.
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy':
        'camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=()',
      'Content-Security-Policy':
        "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
        "font-src 'self' https://fonts.gstatic.com; " +
        "img-src 'self' data: https://fonts.gstatic.com; " +
        "connect-src 'self' ws://localhost:* http://localhost:* ws://127.0.0.1:* http://127.0.0.1:*; " +
        "frame-ancestors 'none';",
    },
  },
  build: {
    // Production: enable source maps only if explicitly needed.
    sourcemap: false,
    // Vite 8 is Rolldown/Oxc-based; the esbuild minifier needs esbuild
    // installed separately and is no longer bundled.
    minify: 'oxc',
  },
})
