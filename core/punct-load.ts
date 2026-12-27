// モデルと実行の部品を組み合わせる（PC の main と、スマホの画面で使う）
import * as ort from 'onnxruntime-web/wasm'
import { Punctuator } from './punct.ts'

export async function load(model: Uint8Array, vocab: string, wasm: Uint8Array): Promise<Punctuator> {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmBinary = wasm
  const session = await ort.InferenceSession.create(model)
  return new Punctuator(vocab, async (ids) => {
    const d = [1, ids.length]
    const out = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), d),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), d),
    })
    return out.logits.data as Float32Array
  })
}
