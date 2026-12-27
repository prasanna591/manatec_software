export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://127.0.0.1:8099/api/v1' : 'https://127.0.0.1:8099/api/v1');

// Production builds must use HTTPS. In dev, HTTP is allowed for LAN testing.
if (!import.meta.env.DEV && API_BASE.startsWith('http://')) {
  throw new Error('VITE_API_URL must use https:// in production builds.');
}
