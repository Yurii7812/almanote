import { expect, test } from 'vitest'
import { placeAround } from '../core/place.ts'
import { embed, extract, swapLine, webLine, type Net } from '../core/web.ts'
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
const net: Net = { title: 'りんご', words: [{ id: 4, x: 1, y: 2, text: '高い', ref: '2026-12-24#3', fill: 4 }, { id: 7, x: 3, y: 4, text: '来週まで\n待つ' }, { id: 9, x: 5, y: 6, text: 'ひとり', ref: '2026-12-w4' }], lines: [[4, 7, 1, 0, ''], [7, 9, 0, 3, 'だから']] }
test('画像の中に入れて、取り出す', async () => {
  const p = await embed(PNG, net), out = await extract(p)
  expect(out).toEqual({ title: 'りんご', words: net.words.map((w, id) => ({ ...w, id })), lines: [[0, 1, 1, 0, ''], [1, 2, 0, 3, 'だから']] })
  expect([...p.slice(-12)]).toEqual([...PNG.slice(-12)])
  expect(await extract(PNG)).toBeUndefined()
  expect(await extract(new Uint8Array(3))).toBeUndefined()
})
test('md の1行。直した時は、そこだけが替わる', () => {
  const a = webLine(net, 'web-2026-12-24.png')
  expect(a).toBe('[web:りんご](attachments/web-2026-12-24.png) [2026-12-24(3)](2026-12-24.md#3) [2026-12-w4](2026-12-w4.md)')
  const b = webLine({ ...net, title: 'り[ん]ご', words: [] }, 'web-2026-12-24-2.png')
  expect(b).toBe('[web:り ん ご](attachments/web-2026-12-24-2.png)')
  expect(swapLine(`前 ${a} 後ろ [12-23](2026-12-23.md)`, 'web-2026-12-24.png', b)).toBe(`前 ${b} 後ろ [12-23](2026-12-23.md)`)
  expect(swapLine(b, 'web-2026-12-24.png', a)).toBe(b)
})
test('まわりに置いても重ならない', () => {
  const all = [{ x: 0, y: 0, w: 100, h: 36 }]
  for (let i = 0; i < 20; i++) all.push({ ...placeAround(all[0], all.slice(1), { size: { w: 120, h: 40 } }), w: 120, h: 40 })
  for (const a of all) for (const b of all) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)
})
