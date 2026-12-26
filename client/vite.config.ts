import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Connect, type Plugin } from 'vite'

function serveNotFound(directory: string): Connect.NextHandleFunction {
  const page = resolve(directory, '404.html')

  return (req, res, next) => {
    const pathname = req.url?.split('?', 1)[0]
    const accept = req.headers.accept
    if ((req.method !== 'GET' && req.method !== 'HEAD') ||
        !pathname || pathname === '/' || pathname === '/index.html' || /^\/api(?:\/|$)/.test(pathname) ||
        (accept && accept !== '*/*' && !accept.includes('text/html'))) return next()

    readFile(page).then(html => {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(req.method === 'HEAD' ? undefined : html)
    }, next)
  }
}

const notFoundPage: Plugin = {
  name: 'catix-not-found',
  configureServer(server) {
    return () => server.middlewares.use(serveNotFound(server.config.publicDir))
  },
  configurePreviewServer(server) {
    return () => server.middlewares.use(serveNotFound(resolve(server.config.root, server.config.build.outDir)))
  },
}

export default defineConfig({
  appType: 'mpa',
  plugins: [react(), notFoundPage],
  server: {
    strictPort: true,
    headers: { 'Referrer-Policy': 'no-referrer-when-downgrade' },
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
})
