// 句読点を足す。モデルは最初に使う時に読む
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { load } from '../core/punct-load.ts'
import type { Punctuator } from '../core/punct.ts'

let model: Promise<Punctuator> | undefined
export async function punct(text: string, breaks?: boolean): Promise<string> {
  const dir = join(import.meta.dirname, 'punct')
  model ??= Promise.all([readFile(join(dir, 'model.onnx')), readFile(join(dir, 'vocab.tsv'), 'utf8'), readFile(join(dir, 'ort.wasm'))])
    .then(([m, v, w]) => load(m, v, w))
  model.catch(() => { model = undefined })
  return (await model).add(text, breaks)
}
