import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import * as doc from '../core/doc.ts'
import * as J from '../core/journal.ts'
import { mergeFile, renumber, rewrite } from '../core/merge.ts'
import * as stamp from '../core/stamp.ts'
import { filled, toLines, toText } from '../core/text.ts'

const DAY = '2026-12-24'
const base = toText(doc.newDay(DAY, '2026-12-24T07:00:00+09:00'))
const read = (t: string) => stamp.parse(toLines(t))
const write = (e: stamp.Entry[]) => toText(stamp.join(e))
const send = (t: string, text: string, at: string, size = 30) => write(J.marked(J.append(read(t), text, `${DAY}T${at}`), size))
const said = (t: string) => J.bubbles(read(t)).flatMap((b) => (b.kind === 'bubble' ? [b.lines.join('/')] : ['---']))
/** 番号を付け替えてから合わせる（同期と同じ順） */
function sync(o: string | undefined, a: string, b: string, name = DAY) {
  const r = renumber(o, a, b)
  return mergeFile(name, o, a, r.size ? rewrite(name, o, b, new Map([[name, r]])) : b)
}

test('離れて書いた5つが、時刻の順に並ぶ', () => {
  let pc = send(base, 'PC1', '10:00:00'); pc = send(pc, 'PC2', '12:00:00')
  let ph = send(base, 'ス1', '09:00:00'); ph = send(ph, 'ス2', '11:00:00'); ph = send(ph, 'ス3', '13:00:00')
  const m = sync(base, pc, ph)
  expect(said(m)).toEqual(['ス1', 'PC1', 'ス2', 'PC2', 'ス3'])
  expect(sync(m, m, m)).toBe(m)
  const more = send(m, '最後', '14:00:00')
  expect(sync(m, m, more)).toBe(more)
})

test('前からある文の続きでも、時刻の順に混ざる', () => {
  const o = send(base, '前から', '08:00:00')
  const pc = write(J.append(J.rule(read(o)), 'PC', `${DAY}T10:00:00`))
  const ph = write(J.append(J.rule(read(o)), 'スマホ', `${DAY}T09:00:00`))
  expect(said(sync(o, pc, ph))).toEqual(['前から', '---', 'スマホ', '---', 'PC'])
})

test('同じ行を両方が直したら、PC の、スマホの、の順に両方残る', () => {
  const o = send(send(base, 'りんご', '08:00:00'), 'みかん', '08:01:00')
  const edit = (t: string, x: string, y: string) => { const e = read(t); const b = J.bubbles(e).find((q) => q.kind === 'bubble' && q.lines[0] === x) as J.Bubble; return write(J.replaceBubble(e, b, y)) }
  expect(said(sync(o, edit(o, 'りんご', 'りんごP'), edit(o, 'りんご', 'りんごS'))).slice(0, 2).join()).toMatch(/りんごP.*りんごS/)
  // 片方が消し、片方が直した → 直したほうが残る
  const cut = (t: string, x: string) => { const e = read(t); return write(J.removeBubble(e, J.bubbles(e).find((q) => q.kind === 'bubble' && q.lines[0] === x) as J.Bubble)) }
  expect(said(sync(o, cut(o, 'りんご'), edit(o, 'りんご', 'りんごS')))).toEqual(['りんごS', 'みかん'])
  expect(said(sync(o, cut(o, 'りんご'), o))).toEqual(['みかん'])
})

test('目印の番号がぶつかったら、スマホの新しいほうと、それを指す所が変わる', () => {
  const pc = send(base, Array.from({ length: 8 }, (_, i) => `P${i}`).join('\n'), '10:00:00', 3)
  let ph = send(base, Array.from({ length: 8 }, (_, i) => `S${i}`).join('\n'), '11:00:00', 3)
  ph = toText(doc.setToc(toLines(ph), [{ id: 2, ind: '', text: 'S3 の話' }]))
  const r = renumber(base, pc, ph)
  expect([...r]).toEqual([['1', '4'], ['2', '5'], ['3', '6']])
  const m = sync(base, pc, ph)
  const l = toLines(m), id = doc.parse(l).items[0].id
  expect(stamp.split(l[doc.target(l, String(id))]).t).toBe('S3')
  const other = rewrite('2026-12-25', undefined, `[${DAY}(2)](${DAY}.md#2)\n[文](${DAY}.md#r1)\n`, new Map([[DAY, r]]))
  expect(other).toBe(`[${DAY}(5)](${DAY}.md#5)\n[文](${DAY}.md#r1)\n`)
})

test('目次を作り直しても、スマホで足した1行は消えない', () => {
  const o = toText(doc.setToc(toLines(send(base, '本文', '08:00:00')), [{ id: 1, ind: '', text: '前の1' }, { id: 1, ind: '', text: '前の2' }]))
  const pc = toText(doc.setToc(toLines(o), [{ id: 1, ind: '', text: 'AIの1' }]))
  const ph = toText(doc.setToc(toLines(o), [{ id: 1, ind: '', text: '前の1' }, { id: 1, ind: '', text: '前の2' }, { id: 1, ind: '', text: '足した' }]))
  expect(doc.parse(toLines(sync(o, pc, ph))).items.map((x) => x.text)).toEqual(['AIの1', '足した'])
})

test('週は、見出しごとに合わせる', () => {
  const w = (a: string, b: string, c = '') => `---\ncreated: x\n---\n# 2026年12月 第4週（12/20〜26）\n[12月](2026-12.md)\n\n# [12-23](2026-12-23.md)\n${a}\n# [12-24](2026-12-24.md)\n${b}${c}`
  const m = mergeFile('2026-12-w4', w('', '- あ\n'), w('- P\n', '- あ\n'), w('- S\n', '- あ\n- い\n', '\n# [12-25](2026-12-25.md)\n'))
  expect(m).toBe(w('- P\n- S\n', '- あ\n- い\n', '\n# [12-25](2026-12-25.md)\n'))
})

test('一番上は両方残し、created は早いほう', () => {
  const o = toLines(base)
  const a = toText(o.with(1, 'created: 2026-12-24T09:00:00+09:00').toSpliced(2, 0, 'mood: a').with(4, '# 2026-12-24（木） 晴れ'))
  const b = toText(o.toSpliced(2, 0, 'place: b').with(4, '# 2026-12-24（木） 寒い'))
  const m = toLines(mergeFile(DAY, base, a, b))
  expect(m.slice(0, 6)).toEqual(['---', 'created: 2026-12-24T07:00:00+09:00', 'mood: a', 'place: b', '---', '# 2026-12-24（木） 晴れ 寒い'])
})

test('でたらめな編集を合わせても、足した行は必ず残り、形も崩れない', () => {
  let seed = +(process.env.SEED ?? 5), n = 0
  const rnd = (k: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * k) }
  const sample = readFileSync('fixtures/vault/2026-12-24.md', 'utf8')
  const edit = (t: string, who: string) => {
    let e = read(t)
    for (let k = rnd(5); k > 0; k--) {
      const at = `${DAY}T${String(8 + rnd(12)).padStart(2, '0')}:${String(rnd(60)).padStart(2, '0')}:00`
      const bs = J.bubbles(e).filter((b): b is J.Bubble => b.kind === 'bubble' && !b.lines.some((l) => l.includes('```')))
      const b = bs[rnd(bs.length)]
      const op = rnd(8)
      if (op < 3) e = J.append(e, Array.from({ length: 1 + rnd(4) }, () => rnd(5) ? `${who}${n++}` : '').join('\n'), at)
      else if (op === 3) e = J.append(J.rule(e), `${who}${n++}`, at)
      else if (op === 4 && b) e = J.replaceBubble(e, b, b.lines.map((l, i) => i ? l : `${who}${n++}`).join('\n'))
      else if (op === 5 && b) e = J.removeBubble(e, b)
      else if (op === 6 && b) e = J.anchor(e, b.from).entries
      else { const l = stamp.texts(e); const ms = doc.parse(l).marks; if (ms.length) { const m = ms[rnd(ms.length)].id; const x = doc.setToc(l, [...doc.parse(l).items, { id: m, ind: '', text: `${who}${n++}` }]); e = stamp.update(e, x, at) } }
      e = J.marked(e, rnd(3) ? 30 : 4)
    }
    return write(e)
  }
  for (let i = 0; i < 4000; i++) {
    const o0 = rnd(2) ? sample : base
    const o = rnd(6) ? edit(o0, 'O') : o0
    const a = edit(o, 'P'), b = edit(o, 'S')
    const m = sync(rnd(12) ? o : undefined, a, b)
    const lines = toLines(m)
    const text = (t: string) => toLines(t).map((l) => stamp.split(l).t).filter((l) => filled(l) && !doc.isMark(l) && !doc.isRule(l)).map((l) => doc.item(l)?.text ?? l)
    const got = new Set(text(m)), was = new Set(text(o))
    for (const l of [...text(a), ...text(b)]) if (!was.has(l)) expect(got, `${i}: ${l} が消えた\n${m}`).toContain(l)
    // 形：目印は重ならず、目次は番号の順で、見出しは1つずつ
    const all = [...m.matchAll(/<a id="(r?\d+)">/g)].map((x) => x[1])
    expect(new Set(all).size, `${i}: 番号が重なる\n${m}`).toBe(all.length)
    const items = doc.parse(lines).items.map((x) => x.id)
    expect(items).toEqual([...items].sort((x, y) => x - y))
    for (const id of items) expect(all, `${i}: 目次の先が無い`).toContain(String(id))
    expect(lines.filter((l) => l === doc.JOURNAL).length).toBe(1)
    for (let k = 1; k < lines.length; k++) if (k > doc.head(lines).last && doc.isRule(lines[k])) expect(filled(lines[k - 1]), `${i}: 区切りの上に空行が無い\n${m}`).toBe(false)
    expect(sync(m, m, m)).toBe(m)
    expect(sync(o, m, b === o ? o : m)).toBe(m)
  }
}, 60000)
