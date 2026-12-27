// 句読点。期待する結果は、参照実装と突き合わせた Java 版（スマホの句読点アプリ）の出力。モデルが無ければ飛ばす（node tools/model.mjs）
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, test } from 'vitest'
import { load } from '../core/punct-load.ts'
import { needs } from '../core/punct.ts'

const CASES: [string, string][] = [
 [
  "明日の会議は午後三時から始まります資料の準備をお願いします",
  "明日の会議は、午後三時から始まります。資料の準備をお願いします。"
 ],
 [
  "今日めっちゃ疲れたわもう寝る",
  "今日、めっちゃ疲れたわ、もう寝る。"
 ],
 [
  "これって本当に大丈夫なんですか",
  "これって、本当に大丈夫なんですか。"
 ],
 [
  "すみません駅はどこですかちょっと道に迷ってしまって",
  "すみません、駅はどこですか。ちょっと道に迷ってしまって。"
 ],
 [
  "えーとそれでですね来週の金曜日までに見積もりを送っていただけると助かります",
  "えーと、それでですね、来週の金曜日までに見積もりを送っていただけると助かります。"
 ],
 [
  "やったついに合格したよ本当にありがとう",
  "やった、ついに合格したよ、本当にありがとう。"
 ],
 [
  "雨が降りそうなので傘を持って行った方がいいかもしれませんね",
  "雨が降りそうなので、傘を持って行った方がいいかもしれませんね。"
 ]
]
const read = (f: string) => new Uint8Array(readFileSync(f))
const ready = existsSync('assets/punct/model.onnx')
const make = () => load(read('assets/punct/model.onnx'), readFileSync('assets/punct/vocab.tsv', 'utf8'),
  read(createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm')))

test.skipIf(!ready)('参照実装と同じ結果になる', async () => {
  const p = await make()
  for (const [s, w] of CASES) expect(await p.line(s)).toBe(w)
})

test('足すのは、句読点の足りない行だけ', () => {
  const long = '今日は朝から雨が降ってたから駅まで歩くのやめてバスに乗ったんだけどかなり混んでて座れなかった'
  expect(needs(long)).toBe(true)
  expect(needs('短い行')).toBe(false)
  expect(needs('- ' + long)).toBe(false)
  expect(needs(long.replace('から', 'から。').replace('けど', 'けど、') + '。')).toBe(false)
  expect(needs('今日の目次が表示される感じ')).toBe(true)
  expect(needs('今日の目次が表示される感じ。')).toBe(false)
})

test.skipIf(!ready)('元の字は変えない（日本語の後の ? だけ全角）', async () => {
  const p = await make()
  const s = 'ＡＢＣ１２３を　確認してから ｶﾞｲﾄﾞﾌﾞｯｸは持ちましたか? https を使うかどうかも明日のうちに決めておきたいと思っています'
  const out = await p.add(s)
  expect(out.replace(/[、。？]/g, '')).toBe(s.replace(/[?]/g, ''))
  expect(out).toContain('ましたか？') // 元からある ? は、そのまま全角に
})
