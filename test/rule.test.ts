import { expect, test } from 'vitest'
import * as J from '../core/journal.ts'
const e = (s: string) => ['# ジャーナル', '', ...s.split('\n')].map((t) => ({ t })), s = (l: { t: string }[]) => l.slice(2).map((x) => x.t).join('\n')
const rules = (l: { t: string }[]) => J.bubbles(l).filter((x) => x.kind === 'rule')
test('区切りを消しても、前後の文はつながらず、目印は残る', () => {
  for (const [a, b] of [['あ\n\n---\n\nい', 'あ\n\nい'], ['あ\n\n---', 'あ'], ['---\n\nい', 'い'], ['あ\n\n---\n\n<a id="2"></a>\nい', 'あ\n\n<a id="2"></a>\nい'], ['あ\n\n---\nい', 'あ\n\nい']]) {
    const x = e(a), out = J.removeRule(x, x, rules(x)[0].from)
    expect(s(out)).toBe(b)
  }
})
test('外で行がずれていても、同じ所の区切りだけを消す', () => {
  const was = e('あ\n\n---\n\nい\n\n---\n\nう'), now = e('外\n\n---\n\n外2\n\nあ\n\n---\n\nい\n\n---\n\nう')
  expect(s(J.removeRule(now, was, rules(was)[1].from))).toBe('外\n\n---\n\n外2\n\nあ\n\n---\n\nい\n\nう')
  expect(J.removeRule(e('別'), was, rules(was)[0].from)).toEqual(e('別'))
})
