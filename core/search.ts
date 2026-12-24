import * as dates from './dates.ts'
import * as doc from './doc.ts'
import { split } from './stamp.ts'
import { filled } from './text.ts'

export type Scope = 'all' | 'journal' | 'sum'
/** at = ファイルの行、block = ジャーナルのブロック、section = 週から上の見出し */
export interface Hit { name: string; at: number; text: string; time?: string; block?: number; section?: string; sum: boolean }

/** 画面に見えない印を外した文字。見せない行なら undefined */
export function plain(l: string): string | undefined {
  if (doc.isMark(l)) return
  l = split(l).t.replace(/<a id="r?\d+"><\/a>/g, '')
  const it = doc.item(l)
  if (it) return it.text
  return l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[ \t]*[-*+] /, '')
}
export const terms = (q: string) => q.toLowerCase().split(/[\s　]+/).filter(Boolean)

/** 1つのファイルの中で当たった行（下から＝新しい順） */
export function searchFile(name: string, lines: string[], words: string[], scope: Scope): Hit[] {
  if (!words.length || !dates.kind(name)) return []
  const day = dates.kind(name) === 'day'
  const { last } = doc.head(lines)
  const d = doc.parse(lines)
  const out: Hit[] = []
  let block: number | undefined, section: string | undefined
  for (let i = last; i < lines.length; i++) {
    const s = /^# \[.*?\]\(([^)]+)\.md\)/.exec(lines[i])
    if (!day && s) { section = s[1]; continue }
    if (lines[i] === doc.TOC || lines[i] === doc.JOURNAL) continue
    const sum = !day || d.journal === undefined || i < d.journal
    if (!sum) block = doc.markId(lines[i]) ?? block
    if (scope !== 'all' && (scope === 'sum') !== sum) continue
    const text = plain(lines[i])
    if (!filled(text)) continue
    const low = text!.toLowerCase()
    if (words.every((w) => low.includes(w))) out.push({ name, at: i, text: text!, time: split(lines[i]).c, block: day ? doc.item(lines[i])?.id ?? block : undefined, section, sum })
  }
  return out.reverse()
}
