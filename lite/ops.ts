// スマホの小さい版の動き。どれも「行の並びとカーソルの行 → 新しい行の並び」で、画面やファイルには触らない
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import { split } from '../core/stamp.ts'
import { filled } from '../core/text.ts'

export interface Edit { lines: string[]; row: number }
/** ジャーナルの、区切りから区切りまで。first は最初の文の行 */
export interface Topic { from: number; to: number; first: number }

export function topics(lines: string[]): Topic[] {
  const j = lines.indexOf(doc.JOURNAL)
  if (j < 0) return []
  const out: Topic[] = []
  let from = j + 1
  for (let i = j + 1; i <= lines.length; i++) {
    if (i < lines.length && !doc.isRule(lines[i])) continue
    for (let k = from; k < i; k++) if (filled(lines[k]) && !doc.isMark(lines[k])) { out.push({ from, to: i, first: k }); break }
    from = i + 1
  }
  return out
}

/** その話に付いている目印のうち、目次に入っている番号 */
function tocId(lines: string[], t: Topic): number | undefined {
  const items = new Set(doc.parse(lines).items.map((x) => x.id))
  // 話のすぐ上（区切りの下）の目印も、その話のもの
  for (let i = t.from; i < t.to; i++) { const id = doc.markId(lines[i]); if (id !== undefined && items.has(id)) return id }
}
export const topicAt = (lines: string[], row: number): Topic | undefined => {
  const all = topics(lines)
  return [...all].reverse().find((t) => row >= t.from) ?? all[0]
}

/** `[` `]`：前／次の区切りの話の頭へ。`{` `}`：まだ目次に入れていない話へ */
export function move(lines: string[], row: number, dir: 1 | -1, untocOnly: boolean): number {
  const at = topics(lines).filter((t) => !untocOnly || tocId(lines, t) === undefined).map((t) => t.first)
  const to = dir > 0 ? at.find((r) => r > row) : [...at].reverse().find((r) => r < row)
  return to ?? row
}

const nextId = (lines: string[]) => {
  const d = doc.parse(lines)
  return Math.max(0, ...d.items.map((x) => x.id), ...d.marks.map((x) => x.id)) + 1
}
/** 題を付けずに入れる時の、書き出し40字 */
export function headText(lines: string[], row: number): string {
  const l = lines[row] ?? ''
  const t = l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[ \t]*(?:[-*+#>]+|\d+[.)]) +/, '').replace(/[[\]\\]/g, '').trim()
  return [...t].slice(0, 40).join('')
}
/** ga / gA：カーソルの話を目次に入れる。もう入っていれば、題を直す */
export function addToc(lines: string[], row: number, title?: string): Edit | undefined {
  const t = topicAt(lines, row)
  if (!t) return
  let out = [...lines], id = tocId(lines, t), at = row
  const text = (title ?? headText(lines, t.first)).trim()
  if (!text) return
  if (id === undefined) {
    let m: number | undefined
    for (let i = t.from; i <= t.first; i++) m = doc.markId(out[i]) ?? m
    if (m === undefined) {
      m = nextId(out)
      out.splice(t.first, 0, `<a id="${m}"></a>`)
      if (at >= t.first) at++
    }
    id = m
  }
  const items = doc.parse(out).items.map((x) => ({ id: x.id, ind: x.ind, text: x.text }))
  const same = items.find((x) => x.id === id)
  if (same) same.text = text; else items.push({ id, ind: '', text })
  const before = out.length
  out = doc.setToc(out, items)
  return { lines: out, row: at + out.length - before }
}

/** その行が入っているブロックの番号。目印が無ければ付ける（gr・返信で使う） */
export function blockAt(lines: string[], row: number, size = doc.BLOCK): { lines: string[]; id?: number } {
  const t = topicAt(lines, row)
  if (!t) return { lines }
  const out = doc.ensureMarks(lines, size)
  const text = lines[Math.max(t.first, Math.min(row, t.to - 1))]
  // 目印が増えた分だけ、行がずれる
  let k = -1
  for (let i = 0, n = 0; i < out.length; i++) {
    if (doc.isMark(out[i]) && !doc.isMark(lines[n])) continue
    if (n === Math.max(t.first, Math.min(row, t.to - 1)) && out[i] === text) { k = i; break }
    n++
  }
  const marks = doc.parse(out).marks
  const m = [...marks].reverse().find((x) => x.at <= k) ?? marks[0]
  return { lines: out, id: m?.id }
}

/** 上に空行が要るか。文があれば要る。区切り・見出し・目印・箇条書きの後は足さない */
export const needsGap = (above: string | undefined) =>
  filled(above) && !doc.isRule(above) && !doc.isMark(above) && !/^#|^[ \t]*[-*+] |^---$/.test(above!)

/** gr：カーソルの下（空の行ならそこ）にリンクの行を入れる */
export function insertLink(lines: string[], row: number, link: string, kind: dates.Kind): Edit {
  const out = [...lines]
  const line = out[row] ?? ''
  let text = link
  if (kind === 'day') {
    const it = doc.item(line)
    const j = out.indexOf(doc.JOURNAL)
    if (it) text = doc.itemLine(it.id, it.ind, link)
    else if (j >= 0 && row < j) row = j
  } else {
    row = Math.max(row, doc.head(out).last)
    const m = /^([ \t]*)[-*+] /.exec(line)
    text = `${m?.[1] ?? ''}- ${link}`
  }
  const blank = !(out[row] ?? '').replace(/^[ \t]*[-*+]( |$)/, '').trim()
  let at = row < doc.head(out).last || out[row] === doc.JOURNAL || !blank ? row + 1 : row
  if (at === row) out.splice(row, 1)
  const add = needsGap(out[at - 1]) && !/^[ \t]*[-*+] /.test(text) ? ['', text] : out[at - 1] === doc.JOURNAL ? ['', text] : [text]
  // ジャーナルの見出しや空行との間も、詰めない
  out.splice(at, 0, ...add)
  return { lines: out, row: at + add.length - 1 }
}

/** 区切りを、カーソルの行の下に入れる */
export function insertRule(lines: string[], row: number): Edit {
  const j = lines.indexOf(doc.JOURNAL)
  let at = Math.max(row, j)
  while (at > j && !filled(lines[at])) at--
  if (at <= j || doc.isRule(lines[at])) return { lines, row }
  let next = at + 1
  while (next < lines.length && !filled(lines[next])) next++
  const rest = lines.slice(next)
  if (rest.length && doc.isRule(rest[0])) return { lines, row }
  const head = [...lines.slice(0, at + 1), '', '---', '']
  return { lines: [...head, ...(rest.length ? ['', ...rest] : [''])], row: head.length }
}

/** 返信：元へのリンクを上に置いて、ジャーナルの一番下で書く */
export function reply(lines: string[], link: string): Edit {
  const out = [...lines]
  if (!out.includes(doc.JOURNAL)) out.push('', doc.JOURNAL)
  while (out.length && !filled(out[out.length - 1])) out.pop()
  out.push('', link, '')
  return { lines: out, row: out.length - 1 }
}

/** 目次の題 */
export const titles = (lines: string[]) => new Map(doc.parse(lines).items.map((x) => [x.id, x.text]))
/** 目次の題を直した時、同じ題で引用していた所も直す（自分で付けた名前は、そのまま） */
export function follow(text: string, name: string, changed: [number, string, string][]): string {
  for (const [id, was, now] of changed) text = text.replaceAll(`[${was}](${name}.md#${id})`, () => `[${now}](${name}.md#${id})`)
  return text
}
