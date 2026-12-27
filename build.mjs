import { build } from 'esbuild'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
mkdirSync('dist', { recursive: true })
const o = { bundle: true, logLevel: 'warning', target: 'es2023', sourcemap: true }
await Promise.all([
  build({ ...o, entryPoints: ['desktop/main.ts'], outfile: 'dist/main.mjs', platform: 'node', format: 'esm', external: ['electron'] }),
  build({ ...o, entryPoints: ['desktop/headless.ts'], outfile: 'dist/sync.mjs', platform: 'node', format: 'esm' }),
  build({ ...o, entryPoints: ['desktop/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...o, target: 'es2022', entryPoints: ['ui/main.ts'], outfile: 'dist/ui.js', platform: 'browser', format: 'iife', loader: { '.md': 'text' } }),
])
copyFileSync('ui/index.html', 'dist/index.html')
// 背景の模様は、線の色だけを明るい・暗いで変えて、CSS に入れる
const wall = (color) => `url("data:image/svg+xml,${encodeURIComponent(readFileSync('ui/wall.svg', 'utf8').trim().replace('#000', color))}")`
writeFileSync('dist/style.css', readFileSync('ui/style.css', 'utf8').replaceAll(/wall\((#[0-9a-f]+)\)/g, (_, c) => wall(c)))
copyFileSync('assets/almanote-icon.png', 'dist/icon.png')

// スマホ：同じ画面に、頼み先（host.js）だけを足す
const A = 'android/app/src/main/assets'
mkdirSync(A, { recursive: true })
await build({ ...o, sourcemap: false, target: 'es2022', entryPoints: ['android/host.ts'], outfile: `${A}/host.js`, platform: 'browser', format: 'iife' })
copyFileSync('dist/ui.js', `${A}/ui.js`)
copyFileSync('dist/style.css', `${A}/style.css`)
writeFileSync(`${A}/index.html`, readFileSync('ui/index.html', 'utf8').replace('<script src="ui.js">', '<script src="host.js"></script><script src="ui.js">'))

// 句読点のモデルと実行の部品。モデルは node tools/model.mjs で取ってくる
if (existsSync('assets/punct/model.onnx')) {
  const wasm = createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm')
  for (const dir of ['dist/punct', `${A}/punct`]) {
    mkdirSync(dir, { recursive: true })
    for (const f of ['model.onnx', 'vocab.tsv']) copyFileSync(`assets/punct/${f}`, `${dir}/${f}`)
    copyFileSync(wasm, `${dir}/ort.wasm`)
  }
} else console.warn('句読点のモデルがありません（node tools/model.mjs）')
