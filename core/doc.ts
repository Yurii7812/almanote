// ファイルの中身の形（目次・ジャーナル・見えない目印）。行の番号は 0 から
import * as dates from './dates.ts'
import { filled, same } from './text.ts'

export const TOC = '# 目次'
export const JOURNAL = '# ジャーナル'
/** 名前をつけたファイルで、目次の下の本文の見出し（日の「# ジャーナル」と同じ働き） */
export const BODY = '# 本文'
export const INDENT = '  '
export const DEPTH = 4
export const BLOCK = 30 // 1ブロックの行数（設定で変わる）

const ITEM = /^([ \t]*)- \[(\d+)\]\(#\d+\) ?/

export interface Item { id: number; ind: string; text: string }
/** 目次の行 */
export function item(line: string | undefined): Item | undefined {
  const m = line === undefined ? null : ITEM.exec(line)
  if (m) return { id: +m[2], ind: m[1], text: line!.slice(m[0].length) }
}
export const itemLine = (id: number, ind: string, text: string) => `${ind}- [${id}](#${id}) ${text}`

export const markId = (l: string): number | undefined => {
  const m = /<a id="(\d+)"><\/a>/.exec(l)
  return m ? +m[1] : undefined
}
/** 目印だけの行か（r の付くものは、1行を指すリンクの飛び先） */
export const isMark = (l: string | undefined): boolean => l !== undefined && /^<a id="r?\d+"><\/a>$/.test(l)
export const isThumb = (l: string | undefined): boolean =>
  l !== undefined && /^[ \t]*!\[サムネイル\]\([^)]+\)[ \t]*$/.test(l)
/** 区切りの行か */
export const isRule = (l: string | undefined): boolean => l !== undefined && /^[ \t]*-{3,}[ \t]*$/.test(l)

export interface Doc {
  toc?: number
  journal?: number
  items: { at: number; id: number; ind: string; text: string }[]
  marks: { at: number; id: number }[]
}
export function parse(lines: string[]): Doc {
  const d: Doc = { items: [], marks: [] }
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === JOURNAL || lines[i] === BODY) { d.journal = i; break }
    if (lines[i] === TOC && d.toc === undefined) d.toc = i
  }
  if (d.toc !== undefined) {
    for (let i = d.toc + 1; i < (d.journal ?? lines.length); i++) {
      const it = item(lines[i])
      if (it) d.items.push({ at: i, ...it })
    }
  }
  if (d.journal !== undefined) {
    for (let i = d.journal + 1; i < lines.length; i++) {
      const id = markId(lines[i])
      if (id !== undefined) d.marks.push({ at: i, id })
    }
  }
  return d
}

/** 親へのリンクだけの行か */
function isParent(l: string | undefined): boolean {
  const m = /^\[.*?\]\(([0-9A-Za-z-]+)\.md\)$/.exec(l ?? '')
  return m !== null && dates.kind(m[1]) !== undefined
}

/** 一番上の決まった行の、YAML の行数と、全体の行数 */
export function head(lines: string[]): { yaml: number; last: number } {
  let yaml = 0
  if (lines[0] === '---') {
    for (let i = 1; i < Math.min(lines.length, 30); i++) if (lines[i] === '---') { yaml = i + 1; break }
  }
  let last = yaml
  if (/^# \d{4}/.test(lines[last] ?? '') || /^# index(?![0-9A-Za-z])/.test(lines[last] ?? '')) last++
  if (isParent(lines[last])) last++
  return { yaml, last }
}

function headLines(name: string, title?: string): string[] {
  const p = dates.parent(name)
  const out = [title ?? `# ${dates.title(name)}`]
  if (p) out.push(`[${dates.label(p)}](${p}.md)`)
  return out
}

export function newDay(name: string, created = dates.now()): string[] {
  return ['---', `created: ${created}`, '---', ...headLines(name), '', JOURNAL, '']
}

/** 一番上の決まった行を揃える。本人が足したものは残す */
export function ensureHead(lines: string[], name: string, created: string): string[] {
  if (dates.kind(name) === 'note') return lines // 名前をつけたファイルは、本人が書いたまま
  const { yaml, last } = head(lines)
  let top = lines.slice(0, yaml)
  if (yaml === 0) top = ['---', `created: ${created}`, '---']
  else if (!top.slice(1, -1).some((l) => l.startsWith('created:'))) top.splice(1, 0, `created: ${created}`)
  const title = `# ${dates.title(name)}`
  const old = lines[yaml] ?? ''
  let keep = old.startsWith(title) ? old : undefined
  if (keep === undefined && dates.kind(name) === 'week') { // 週の数え方が変わっても、後ろに書き足した言葉は残す
    const rest = /^# \d{4}年\d+月 第.*?週（.*?）(.*)$/.exec(old)
    if (rest) keep = title + rest[1]
  }
  top.push(...headLines(name, keep))
  if (same(top, lines.slice(0, last))) return lines
  if (last === 0 && filled(lines[0])) top.push('')
  return [...top, ...lines.slice(last)]
}

/** ジャーナルに、size 行ごとの目印を入れる。一度入れた目印は動かさず、最後の目印より後ろにだけ足す */
export function ensureMarks(lines: string[], size = BLOCK, upto = Infinity): string[] {
  let out = [...lines]
  let d = parse(out)
  if (d.journal === undefined) {
    const { last } = head(out)
    out.splice(last, 0, ...(last > 0 ? ['', JOURNAL, ''] : [JOURNAL, '']))
    d = parse(out)
  }
  const j = d.journal!
  const max = Math.max(0, ...d.items.map((x) => x.id), ...d.marks.map((x) => x.id))
  let lastText = -1
  for (let i = out.length - 1; i > j; i--) if (filled(out[i]) && !isMark(out[i])) { lastText = i; break }
  if (lastText < 0) return out
  let pos: number
  if (d.marks.length > 0) {
    const l = d.marks[d.marks.length - 1].at
    pos = (isMark(out[l]) ? l + 1 : l) + size
  } else {
    pos = j + 1
    while (!filled(out[pos])) pos++
  }
  const at: number[] = []
  while (pos <= lastText) {
    // 「---」のすぐ上に目印を置くと md では見出しになる。サムネイルとその下の題も分けない
    while (pos <= lastText && pos > j + 1 && (/^[ \t]*[-=]+[ \t]*$/.test(out[pos]) || isThumb(out[pos - 1]))) pos++
    if (pos > lastText) break
    at.push(pos)
    pos += size
  }
  for (let i = at.length - 1; i >= 0; i--) if (max + i + 1 <= upto) out.splice(at[i], 0, `<a id="${max + i + 1}"></a>`)
  return out
}

/** ブロックごとの、本文の最初の行と最後の行の次 */
export function blocks(lines: string[]): { id: number; from: number; to: number }[] {
  const d = parse(lines)
  return d.marks.map((m, i) => {
    const from = isMark(lines[m.at]) ? m.at + 1 : m.at
    let to = i + 1 < d.marks.length ? d.marks[i + 1].at : lines.length
    while (to > from + 1 && !filled(lines[to - 1])) to--
    return { id: m.id, from, to }
  })
}

/** ジャーナルの、目印を除いた行の番号（ファイルの行）。目印が増えても、並びは変わらない */
export function journalRows(lines: string[]): number[] {
  const { journal } = parse(lines), out: number[] = []
  if (journal !== undefined) for (let i = journal + 1; i < lines.length; i++) if (!isMark(lines[i])) out.push(i)
  return out
}
/** at（journalRows の何番目か。小さい順）の行の上に、続きの番号の目印を付ける。upto があれば、その番号まで */
export function markAt(lines: string[], at: number[], upto = Infinity): string[] {
  const d = parse(lines), rows = journalRows(lines), out = [...lines]
  const max = Math.max(0, ...d.items.map((x) => x.id), ...d.marks.map((x) => x.id))
  for (let i = at.length - 1; i >= 0; i--) if (max + i + 1 <= upto && rows[at[i]] !== undefined) out.splice(rows[at[i]], 0, `<a id="${max + i + 1}"></a>`)
  return out
}
/** row から始まる画面に目印を付けるなら、どの行の上か（無ければ -1）。空行は飛ばす。
 * 「---」のすぐ上と、サムネイルとタイトルの間には置けないので、少し上（無理なら下）にする */
export function place(lines: string[], row: number, from: number): number {
  while (row < lines.length && !filled(lines[row])) row++
  const bad = (r: number) => /^[ \t]*[-=]+[ \t]*$/.test(lines[r]) || (r > 0 && isThumb(lines[r - 1]))
  if (row >= lines.length) return -1
  if (!bad(row)) return row
  let up = row
  while (up > from && bad(up)) up--
  if (up > from) return up
  while (row < lines.length && bad(row)) row++
  return row < lines.length ? row : -1
}

/** 書かなかった行を片付ける。目次が空なら見出しごと消す */
export function clean(lines: string[]): string[] {
  const d = parse(lines)
  if (d.journal === undefined) return lines.filter((l) => !/^[ \t]*-[ \t]*$/.test(l))
  const empty = new Set(d.items.filter((x) => !filled(x.text)).map((x) => x.at))
  const out = lines.filter((_, i) => !empty.has(i))
  const e = parse(out)
  if (e.toc !== undefined && !out.slice(e.toc + 1, e.journal).some(filled)) out.splice(e.toc, e.journal! - e.toc)
  return out
}

/** 目次の、箇条書きだけを入れ替える（items は番号の順に並べる） */
export function setToc(lines: string[], items: Item[]): string[] {
  const d = parse(lines)
  if (d.journal === undefined) return lines
  const list = fixIndent([...items].sort((a, b) => a.id - b.id)).filter((x) => filled(x.text))
  const body = list.map((x) => itemLine(x.id, x.ind, x.text))
  const out = [...lines]
  if (d.toc === undefined) {
    if (body.length) out.splice(d.journal, 0, TOC, '', ...body, '')
    return out
  }
  // 目次の中に、箇条書きではない行を本人が書いていれば残す
  const rest = out.slice(d.toc + 1, d.journal).filter((l) => filled(l) && !item(l))
  const section = body.length || rest.length ? [TOC, '', ...body, ...(rest.length ? ['', ...rest] : []), ''] : []
  out.splice(d.toc, d.journal - d.toc, ...section)
  return out
}

/** 字下げを、半角2つで1段・4段まで・すぐ上より1段深い所までに直す */
export function fixIndent<T extends { ind: string }>(items: T[]): T[] {
  let above = -1
  return items.map((x) => {
    const depth = Math.min(Math.floor(x.ind.replace(/\t/g, INDENT).length / 2), above + 1, DEPTH - 1)
    above = depth
    return { ...x, ind: INDENT.repeat(depth) }
  })
}

const SECTION = /^# \[.*?\]\(([^)]+)\.md\)(.*)$/
export interface Section { name: string; at: number; end: number }
/** 週から上の、見出しごとの範囲（end は次の見出しの行） */
export function sections(lines: string[]): Section[] {
  const out: Section[] = []
  lines.forEach((l, i) => {
    if (l.startsWith('# ') && out.length && out[out.length - 1].end < 0) out[out.length - 1].end = i
    const m = SECTION.exec(l)
    if (m && dates.kind(m[1])) out.push({ name: m[1], at: i, end: -1 })
  })
  if (out.length && out[out.length - 1].end < 0) out[out.length - 1].end = lines.length
  return out
}

/** 上のファイルに、下のファイルへのリンクの見出しを足す（名前の順） */
export function addSection(lines: string[], name: string, label: string): string[] {
  const h = `# [${label}](${name}.md)`
  let before = -1
  for (let i = 0; i < lines.length; i++) {
    const m = SECTION.exec(lines[i])
    if (!m) continue
    if (m[1] === name) {
      const l = h + m[2]
      return l === lines[i] ? lines : lines.with(i, l)
    }
    if (m[1] > name && before < 0) before = i
  }
  if (before >= 0) return lines.toSpliced(before, 0, h, '')
  const out = [...lines]
  while (out.length && !filled(out[out.length - 1])) out.pop()
  if (out.length) out.push('')
  out.push(h)
  return out
}

/** 見出しの下に書いてある行（前後の空行は除く） */
export function sectionBody(lines: string[], name: string): string[] {
  const s = sections(lines).find((x) => x.name === name)
  if (!s) return []
  const b = lines.slice(s.at + 1, s.end)
  while (b.length && !filled(b[0])) b.shift()
  while (b.length && !filled(b[b.length - 1])) b.pop()
  return b
}
export function setSection(lines: string[], name: string, body: string[]): string[] {
  const s = sections(lines).find((x) => x.name === name)
  if (!s) return lines
  const last = s.end >= lines.length
  // すぐ上の「見出しと本文の間の空行」は、あれば残す
  const gap = !filled(lines[s.at + 1]) && s.at + 1 < s.end && sectionBody(lines, name).length > 0 && body.length > 0 ? [''] : []
  return [...lines.slice(0, s.at + 1), ...gap, ...body, ...(last ? [] : ['']), ...lines.slice(s.end)]
}

/** 目印 id（'3' や 'r3'）の指す行 */
export function target(lines: string[], id: string): number {
  let i = lines.findIndex((l) => l.includes(`<a id="${id}"></a>`))
  if (i < 0) return -1
  while (i + 1 < lines.length && isMark(lines[i])) i++
  return i
}

/** at 行に飛び先の目印（r の付くもの）を付ける。もうあればそれを使う */
export function anchor(lines: string[], at: number): { lines: string[]; id: string } {
  for (let i = at - 1; i >= 0 && isMark(lines[i]); i--) {
    const m = /"(r\d+)"/.exec(lines[i])
    if (m) return { lines, id: m[1] }
  }
  const max = Math.max(0, ...lines.map((l) => +(/<a id="r(\d+)"><\/a>/.exec(l)?.[1] ?? 0)))
  const id = `r${max + 1}`
  return { lines: lines.toSpliced(at, 0, `<a id="${id}"></a>`), id }
}
