// 日のジャーナルに書く・直す・返事をする。どれも「今の中身 → 新しい中身」で、ファイルには触らない
import * as dates from './dates.ts'
import * as doc from './doc.ts'
import type { Entry } from './stamp.ts'
import { texts, update } from './stamp.ts'
import { filled } from './text.ts'

const plainEntries = (l: string[]): Entry[] => l.map((t) => ({ t }))

/** 目印を付け直す（時刻はそのまま） */
export function marked(e: Entry[], size = doc.BLOCK, upto = Infinity): Entry[] {
  return withMarks(e, (l) => doc.ensureMarks(l, size, upto))
}
/** 目印を足すだけの書き換え */
export function withMarks(e: Entry[], f: (lines: string[]) => string[]): Entry[] {
  const lines = texts(e), next = f(lines)
  let k = 0
  return next.map((t) => (k < e.length && lines[k] === t ? e[k++] : { t }))
}

/** 一番下に足す。前との間に空行を1つ */
export function append(e: Entry[], text: string, now: string): Entry[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, ''))
  while (lines.length && !filled(lines[0])) lines.shift()
  while (lines.length && !filled(lines[lines.length - 1])) lines.pop()
  if (!lines.length) return e
  const out = texts(e).includes(doc.JOURNAL) ? [...e] : plainEntries(doc.ensureMarks(texts(e)))
  if (out.length && filled(out[out.length - 1].t)) out.push({ t: '' })
  return [...out, ...lines.map((t) => (filled(t) ? { t, c: now } : { t: '' }))]
}

/** 区切りを入れる。まだ何も無い時と、もう区切ってある時は何もしない */
export function rule(e: Entry[]): Entry[] {
  const j = e.findIndex((x) => x.t === doc.JOURNAL)
  let i = e.length - 1
  while (i > j && (!filled(e[i].t) || doc.isMark(e[i].t))) i--
  if (j < 0 || i <= j || doc.isRule(e[i].t)) return e
  return [...e.slice(0, i + 1), ...plainEntries(['', '---'])]
}

/** 区切りを消す。前後の吹き出しがつながらないように、空行を1つ残す。外で変わって見つからなければ、何もしない */
export function removeRule(e: Entry[], was: Entry[], from: number): Entry[] {
  // 番号がずれていたら、前後の文が同じ区切りを探す
  const around = (l: Entry[], i: number) => {
    const w = texts(l).map((t, k) => (doc.isMark(t) || !filled(t) ? -1 : k)).filter((k) => k >= 0), n = w.indexOf(i)
    return [w[n - 1], w[n + 1]].map((k) => (k === undefined ? '' : `${l[k].c ?? ''} ${l[k].t}`)).join('\n')
  }
  const want = around(was, from)
  const at = bubbles(e).filter((x) => x.kind === 'rule' && around(e, x.from) === want).map((x) => x.from).sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0]
  if (at === undefined) return e
  const out = e.toSpliced(at, 1)
  if (at < out.length && !filled(out[at].t) && !filled(out[at - 1].t)) out.splice(at, 1)
  else if (at === out.length && !filled(out[at - 1].t) && filled(out[at - 2]?.t ?? '') && out[at - 2].t !== doc.JOURNAL) out.pop()
  return out
}

export interface Bubble { kind: 'bubble'; from: number; to: number; lines: string[]; at: number[]; time?: string; quote?: Quote }
export interface Rule { kind: 'rule'; from: number; to: number }
/** 相手。id は目印（'3' や 'r1'）で、ファイルごと指す時は無い */
export interface Quote { text: string; name: string; id?: string }

const QUOTE = /^\[([^\]]*)\]\(([0-9a-z-]+)\.md(?:#(r?\d+))?\)$/
export function quoteOf(l: string | undefined): Quote | undefined {
  const m = QUOTE.exec(l ?? '')
  if (m && dates.kind(m[2])) return { text: m[1], name: m[2], id: m[3] }
}

/** ジャーナルを吹き出しに分ける。空行で区切られたひとかたまりが1つ */
export function bubbles(e: Entry[]): (Bubble | Rule)[] {
  const out: (Bubble | Rule)[] = []
  let cur: Bubble | undefined
  const j = e.findIndex((x) => x.t === doc.JOURNAL)
  if (j < 0) return out
  for (let i = j + 1; i < e.length; i++) {
    const { t, c } = e[i]
    if (doc.isMark(t)) continue // 目印は、文の途中にあっても分けない
    if (!filled(t)) { cur = undefined; continue }
    if (doc.isRule(t) && !cur) { out.push({ kind: 'rule', from: i, to: i + 1 }); continue }
    if (!cur) { cur = { kind: 'bubble', from: i, to: i + 1, lines: [], at: [], time: c }; out.push(cur) }
    cur.lines.push(t); cur.at.push(i); cur.to = i + 1
    cur.time ??= c
  }
  for (const b of out) if (b.kind === 'bubble' && b.lines.length > 1) b.quote = quoteOf(b.lines[0])
  return out
}

/** 画面で見ていた吹き出しを、今の中身から探す。外で変わって見つからなければ undefined */
export function find(e: Entry[], b: Pick<Bubble, 'lines' | 'from' | 'time'>): Bubble | undefined {
  const same = bubbles(e).filter((x): x is Bubble => x.kind === 'bubble' && x.time === b.time && x.lines.join('\n') === b.lines.join('\n'))
  return same.sort((x, y) => Math.abs(x.from - b.from) - Math.abs(y.from - b.from))[0]
}

/** 吹き出しの文を入れ替える。時刻は変えない。目印は残す */
export function replaceBubble(e: Entry[], b: Bubble, text: string): Entry[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  while (lines.length && !filled(lines[lines.length - 1])) lines.pop()
  if (!lines.length) return removeBubble(e, b)
  const out: Entry[] = []
  let k = 0
  for (let i = b.from; i < b.to; i++) {
    if (doc.isMark(e[i].t)) out.push(e[i])
    else if (k < lines.length) { out.push({ t: lines[k], c: filled(lines[k]) ? e[i].c ?? b.time : undefined }); k++ }
  }
  for (; k < lines.length; k++) out.push({ t: lines[k], c: filled(lines[k]) ? e[b.at[b.at.length - 1]].c ?? b.time : undefined })
  return [...e.slice(0, b.from), ...out, ...e.slice(b.to)]
}

export function removeBubble(e: Entry[], b: Bubble): Entry[] {
  const marks = e.slice(b.from, b.to).filter((x) => doc.isMark(x.t))
  const head = e.slice(0, b.from)
  let to = b.to
  // すぐ下の空行も。ただし目印のすぐ下が「---」になると見出しになるので、その時は残す
  if (to < e.length && !filled(e[to].t) && !marks.length && !doc.isMark(head[head.length - 1]?.t)) to++
  const tail = e.slice(to)
  if (!tail.length && !marks.length) while (head.length > 1 && !filled(head[head.length - 1].t) && head[head.length - 2].t !== doc.JOURNAL) head.pop()
  return [...head, ...marks, ...tail]
}

/** 相手の行の先頭40字。リンクが切れる文字は外す */
export function quoteText(l: string): string {
  const t = l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[ \t]*(?:[-*+#>]+|\d+[.)]) +/, '').replace(/[[\]\\]/g, '').trim()
  return [...t].slice(0, 40).join('') || '…'
}
export const replyLine = (text: string, name: string, id?: string) => `[${quoteText(text)}](${name}.md${id ? `#${id}` : ''})`

/** 相手の行の上に、飛び先の目印を付ける */
export function anchor(e: Entry[], at: number): { entries: Entry[]; id: string } {
  const r = doc.anchor(texts(e), at)
  return { entries: r.lines.length === e.length ? e : e.toSpliced(at, 0, { t: r.lines[at] }), id: r.id }
}

/** 文字の並びとして書き換える（変わらない行の時刻はそのまま。目次など、時刻の付かない所に使う） */
export function withLines(e: Entry[], f: (lines: string[]) => string[]): Entry[] {
  const a = texts(e), b = f(a)
  return b === a ? e : update(e, b, dates.stampNow())
}
