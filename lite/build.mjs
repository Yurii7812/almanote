import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
const at = (p) => fileURLToPath(new URL(p, import.meta.url))
const o = { bundle: true, logLevel: 'warning' }
await build({ ...o, entryPoints: [at('ui.ts')], outfile: at('out/assets/ui.js'), platform: 'browser', format: 'iife', target: 'es2022' })
await build({ ...o, entryPoints: [at('usb.ts')], outfile: at('out/almanote-usb.mjs'), platform: 'node', format: 'esm', target: 'node20' })
