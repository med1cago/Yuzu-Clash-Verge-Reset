import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import legacy from '@vitejs/plugin-legacy'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import svgr from 'vite-plugin-svgr'

export default defineConfig({
  root: 'src',
  server: { port: 3000 },
  plugins: [
    {
      name: 'check-ririko-audio',
      apply: 'build',
      buildStart() {
        const files = JSON.parse(
          readFileSync('scripts/ririko-audio.json', 'utf8'),
        ) as Record<string, string>
        for (const [name, hash] of Object.entries(files)) {
          const file = path.join('src/components/guide', name)
          if (
            createHash('sha256').update(readFileSync(file)).digest('hex') !==
            hash
          )
            this.error('Audio mismatch: ' + name)
        }
      },
    },
    svgr(),
    react(),
    legacy({
      modernTargets: ['edge>=109', 'safari>=14'],
      renderLegacyChunks: false,
      // Auto-detected from the emitted bundle, dependencies included,
      // so post-Safari-14 APIs never depend on extending a manual list.
      modernPolyfills: true,
      additionalModernPolyfills: [
        path.resolve('./src/polyfills/matchMedia.js'),
        path.resolve('./src/polyfills/WeakRef.js'),
        path.resolve('./src/polyfills/RegExp.js'),
      ],
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        main: path.resolve('src/index.html'),
        peek: path.resolve('src/peek.html'),
      },
    },
    outDir: '../dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
  resolve: {
    alias: {
      '@': path.resolve('./src'),
      '@root': path.resolve('.'),
      'monaco-editor/esm/vs/editor/editor.worker.js':
        'monaco-editor/editor/editor.worker',
    },
  },
  define: {
    OS_PLATFORM: `"${process.platform}"`,
  },
})
