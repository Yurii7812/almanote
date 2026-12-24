// AI に目次を作ってもらう時の、渡す文と、貼られた返事の読み方（docs/AI.md の1）
import * as doc from './doc.ts'
import { filled } from './text.ts'

/** 渡す文。lines は時刻を外した日の中身で、目印はもう付いていること */
export function prompt(manual: string, lines: string[]): string {
  const d = doc.parse(lines)
  if (d.journal === undefined) return ''
  const out: string[] = []
  for (const l of lines.slice(d.journal + 1)) {
    const id = doc.markId(l)
    if (id !== undefined) out.push(`(${id})`)
    if (!doc.isMark(l)) out.push(l.replace(/<a id="r?\d+"><\/a>/g, ''))
  }
  while (out.length && !filled(out[0])) out.shift()
  while (out.length && !filled(out[out.length - 1])) out.pop()
  return `${manual.trimEnd()}\n\n---\n\n${out.join('\n')}\n`
}

/** 貼られたもの → 目次の行。1行も読めなければ空 */
export function read(answer: string, lines: string[]): doc.Item[] {
  const have = new Set(doc.parse(lines).marks.map((m) => m.id))
  const text = answer.replace(/\r\n?/g, '\n')
  const fences = [...text.matchAll(/^[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)(?:^[ \t]*\1[ \t]*$|(?![\s\S]))/gm)].map((m) => m[2])
  const pick = (t: string) => t.split('\n').flatMap((l) => {
    const m = /^([ \t　]*)[-・•*][ \t　]*(.*)$/.exec(l)
    if (!m || /^[-*\s]*$/.test(m[2])) return []
    const x = /^(?:\[(\d+)\]\(#\d+\)|[(（]([\d０-９]+)[)）])[ \t　]*(.*)$/.exec(m[2])
    const num = x ? +(x[1] ?? x[2]).replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) : undefined
    const body = (x ? x[3] : m[2]).trim()
    return body ? [{ ind: m[1].replace(/\t/g, '  ').replace(/　/g, '  '), num, text: body }] : []
  })
  let rows = fences.flatMap(pick)
  if (!fences.length) rows = pick(text)
  // AI によって違う字下げの幅（2・3・4つ）を、段に直す
  const stack: number[] = []
  let id = have.has(1) || !have.size ? 1 : Math.min(...have)
  const items = rows.map((r) => {
    const w = r.ind.length
    while (stack.length && stack[stack.length - 1] >= w) stack.pop()
    stack.push(w)
    if (r.num !== undefined && have.has(r.num)) id = r.num
    return { id, ind: doc.INDENT.repeat(stack.length - 1), text: r.text }
  })
  return doc.fixIndent(items.sort((a, b) => a.id - b.id))
}
