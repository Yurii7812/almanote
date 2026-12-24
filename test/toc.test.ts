import { expect, test } from 'vitest'
import * as doc from '../core/doc.ts'
import { prompt, read } from '../core/toc.ts'
import { LONG, wrap } from '../core/wrap.ts'
import { terms, searchFile } from '../core/search.ts'
import { readFileSync } from 'node:fs'
import { toLines } from '../core/text.ts'

const day = [...doc.newDay('2026-12-24', 'x'), '<a id="1"></a>', 'あ', '', '<a id="2"></a>', '<a id="r1"></a>', 'い']
const show = (t: string) => read(t, day).map((x) => `${x.ind}(${x.id}) ${x.text}`)

test('渡す文には番号の行が入り、目印は入らない', () => {
  expect(prompt('決まり\n', day)).toBe('決まり\n\n---\n\n(1)\nあ\n\n(2)\nい\n')
})
test('崩れた返事でも読める', () => {
  expect(show('はい、作りました。\n- 余計\n```\n- (1) あ\n  - (1) い\n- (2) う\n```\nどうでしょう')).toEqual(['(1) あ', '  (1) い', '(2) う'])
  expect(show('目次です\n・（１）あ\n　・い\n• (9) う\n以上')).toEqual(['(1) あ', '  (1) い', '(1) う'])
  expect(show('```markdown\n- (2) あと\n- (1) 先\n        - (1) 深い\n```')).toEqual(['(1) 先', '  (1) 深い', '(2) あと'])
  expect(show('- [2](#2) そのまま\n    - 四つ下げ')).toEqual(['(2) そのまま', '  (2) 四つ下げ'])
  expect(show('```\n- (1) 閉じ忘れ')).toEqual(['(1) 閉じ忘れ'])
  expect(show('できませんでした。\n---\nすみません')).toEqual([])
})
test('長い行だけ改行し、文字は変えない', () => {
  const t = '今日は朝から雨だったから洗濯はやめて部屋の片付けをしてたんだけど途中で昔のノートが出てきてつい読んじゃったなんか今と同じことで悩んでてちょっと笑った'
  const w = wrap(t)
  expect(w.replaceAll('\n', '')).toBe(t)
  expect(w).toContain('\n\n')
  expect(w).not.toContain('\n\n\n')
  expect(w.split('\n').length).toBeGreaterThan(2)
  for (const s of ['短い', '𠮷'.repeat(LONG), 'https://example.com/' + 'あ'.repeat(60), 'a'.repeat(90)]) expect(wrap(s)).toBe(s)
})
test('検索は、見えない印には当たらない', () => {
  const l = toLines(readFileSync('fixtures/vault/2026-12-24.md', 'utf8'))
  expect(searchFile('2026-12-24', l, terms('datetime'), 'all')).toEqual([])
  expect(searchFile('2026-12-24', l, terms('傘　うーん'), 'all').map((h) => [h.text, h.block, h.sum])).toEqual([['うーん、傘どうしよう。', 1, false]])
  expect(searchFile('2026-12-24', l, terms('傘'), 'sum').map((h) => h.text)).toEqual(['傘は荷物になるなら持たない'])
})
