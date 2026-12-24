import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import * as stamp from '../core/stamp.ts'
import { toLines, toText } from '../core/text.ts'

const V = 'fixtures/vault'
const names = readdirSync(V).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3))

test('週の表の、全部の行が合う', () => {
  const rows = readFileSync('fixtures/weeks.txt', 'utf8').trimEnd().split('\n')
  expect(rows.length).toBeGreaterThan(280)
  for (const r of rows) {
    const [d, w, l] = r.split('\t')
    expect([d, dates.parent(d), dates.label(dates.parent(d)!)]).toEqual([d, w, l])
  }
})

test.each(names)('見本 %s は、読んで書いても1文字も変わらない', (n) => {
  const raw = readFileSync(`${V}/${n}.md`, 'utf8')
  const e = stamp.parse(toLines(raw))
  expect(toText(stamp.join(e))).toBe(raw)
  const k = dates.kind(n)
  if (!k) return
  let l = doc.ensureHead(stamp.texts(e), n, 'x')
  if (k === 'day') {
    l = doc.clean(doc.ensureMarks(l, 30))
    expect(toText(stamp.join(stamp.update(e, l, '2099-01-01T00:00:00')))).toBe(raw)
  } else expect(toText(doc.clean(l))).toBe(raw)
})
