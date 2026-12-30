// ファイルの上の目次は `- [文](#N)`。中で扱う形は `- [N](#N) 文`。読み書きの境目で変える（Neovim 版の doc.from_disk / to_disk と同じ）
import { BODY, INDENT, JOURNAL, TOC, itemLine } from './doc.ts'

/** そのままリンクの表示名にできる文か */
function linkable(t: string): boolean {
  if (!t || /^\s|\s$|\\$/.test(t) || t.includes('](')) return false
  let depth = 0
  for (const c of t) if (c === '[') depth++; else if (c === ']' && --depth < 0) return false
  return depth === 0
}
function inToc(text: string, f: (l: string) => string): string {
  let on = false, stop = false
  return text.split('\n').map((l) => {
    if (l === JOURNAL || l === BODY) stop = true
    if (stop) return l
    if (l === TOC) { on = true; return l }
    return on ? f(l) : l
  }).join('\n')
}
export const toDisk = (text: string): string => inToc(text, (l) => {
  const m = /^([ \t]*)- \[(\d+)\]\(#\d+\) ?(.*)$/.exec(l)
  return m && linkable(m[3]) && m[3] !== m[2] ? `${m[1]}- [${m[3]}](#${m[2]})` : l
})
export const fromDisk = (text: string): string => inToc(text, (l) => {
  const old = /^\s*- \[(\d+)\]\(#(\d+)\)/.exec(l)
  if (old && old[1] === old[2]) return l
  const m = /^(\s*)- \[(.*)\]\(#(\d+)\)$/.exec(l)
  return m && linkable(m[2]) ? itemLine(+m[3], m[1].replaceAll('\t', INDENT), m[2]) : l
})
