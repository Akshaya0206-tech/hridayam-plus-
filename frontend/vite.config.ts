import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Lists built files so the service worker can cache the whole shell on first visit. */
const assetManifest = (): Plugin => ({
  name: 'asset-manifest',
  apply: 'build',
  generateBundle(_, bundle) {
    // Only latin fonts are cached up front; other scripts use system fonts.
    const files = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) || /latin-wght-normal.*\.woff2$/.test(f))
    this.emitFile({ type: 'asset', fileName: 'asset-manifest.json', source: JSON.stringify(files.map((f) => `/${f}`)) })
    // A new version per build makes browsers replace the whole offline shell after an update.
    const version = createHash('sha256').update(files.sort().join()).digest('hex').slice(0, 10)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync('sw.js', 'utf8').replace('__BUILD__', version) })
  },
})

const proxy = { '/api': { target: process.env.HP_API_URL ?? 'http://127.0.0.1:8000', changeOrigin: false } }

export default defineConfig({
  plugins: [react(), tailwindcss(), assetManifest()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
})
