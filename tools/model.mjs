// 句読点のモデルを assets/punct/ に取ってくる（37MB。リポジトリには入れない）
// oboroge0/hayamimi-punct-ja-4class（MIT、学習データ FineWeb-2 ODC-By）
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const BASE = 'https://huggingface.co/oboroge0/hayamimi-punct-ja-4class/resolve/main'
const OUT = 'assets/punct'
const get = async (path, sha) => {
  const r = await fetch(`${BASE}/${path}`)
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  const d = Buffer.from(await r.arrayBuffer())
  if (createHash('sha256').update(d).digest('hex') !== sha) throw new Error(`${path}: 中身が違います`)
  return d
}
mkdirSync(OUT, { recursive: true })
if (!existsSync(`${OUT}/model.onnx`)) writeFileSync(`${OUT}/model.onnx`, await get('quantized_ort/punct_4class.int8.onnx', '8295f79d0e6c9b2ea8dd2276813a6e5fe121799aaf9a80def45456f28be41461'))
if (!existsSync(`${OUT}/vocab.tsv`)) {
  const t = JSON.parse(await get('hf/tokenizer.json', '368d21a3ac020cf7795d4ebe1c7b66ab661fbded97c007250a828253905a803c'))
  writeFileSync(`${OUT}/vocab.tsv`, t.model.vocab.map(([w, s]) => `${w}\t${s}\n`).join(''))
}
