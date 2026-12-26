const apiOrigin = process.env.RENDER_API_ORIGIN
if (!apiOrigin) throw new Error('Set RENDER_API_ORIGIN to the HTTPS address of the Render service')
const api = new URL(apiOrigin)
if (api.protocol !== 'https:' || api.href !== api.origin + '/') {
  throw new Error('RENDER_API_ORIGIN must be an HTTPS origin without a path or credentials')
}

const contentPolicy = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' https://accounts.google.com/gsi/style",
  "frame-src https://accounts.google.com/gsi/",
  "connect-src 'self' https://accounts.google.com/gsi/",
  "img-src 'self' https://cdn.dummyjson.com data:",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self' https://www.liqpay.ua",
].join('; ')

export const config = {
  framework: 'vite',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  headers: [{
    source: '/(.*)',
    headers: [
      { key: 'Content-Security-Policy', value: contentPolicy },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
    ],
  }],
  rewrites: [{ source: '/api/:path*', destination: api.origin + '/api/:path*' }],
}
