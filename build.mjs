import { build } from 'esbuild'
import { copyFileSync, mkdirSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
const o = { bundle: true, logLevel: 'warning', target: 'es2023', sourcemap: true }
await Promise.all([
  build({ ...o, entryPoints: ['desktop/main.ts'], outfile: 'dist/main.mjs', platform: 'node', format: 'esm', external: ['electron'] }),
  build({ ...o, entryPoints: ['desktop/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...o, target: 'es2022', entryPoints: ['ui/main.ts'], outfile: 'dist/ui.js', platform: 'browser', format: 'iife', loader: { '.md': 'text' } }),
])
copyFileSync('ui/index.html', 'dist/index.html')
copyFileSync('ui/style.css', 'dist/style.css')
copyFileSync('assets/almanote-icon.png', 'dist/icon.png')
