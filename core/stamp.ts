// 行ごとの時刻。ファイルでは、行の先頭（「- 」「## 」などの後ろ）に <time datetime="…"></time> と入る。
// 開いている間は本文から外して別に持つ
import { diff } from './diff.ts'
import { JOURNAL, isMark } from './doc.ts'
import { filled } from './text.ts'

/** t = 文字、c = 時刻 */
export interface Entry { t: string; c?: string }
const TAG = /^<time datetime="(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)"><\/time>/

/** 行の先頭の記号の長さ */
export function prefix(l: string): number {
  for (const r of [/^[ \t]*[-*+] +/, /^[ \t]*\d+[.)] +/, /^#+ +/, /^[ \t]*>[> ]*/, /^ +/]) {
    const m = r.exec(l)
    if (m) return m[0].length
  }
  return 0
}

export function split(l: string): Entry {
  if (!l.includes('<time ')) return { t: l }
  const n = prefix(l)
  const m = TAG.exec(l.slice(n))
  return m ? { t: l.slice(0, n) + l.slice(n + m[0].length), c: m[1] } : { t: l }
}

/** 時刻を付けられる行か */
export function allowed(lines: string[]): boolean[] {
  let on = false
  let fence: string | undefined
  return lines.map((l) => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(l)?.[1]
    if (l === JOURNAL && !fence) { on = true; return false }
    if (on && f) {
      if (!fence) fence = f
      else if (f[0] === fence[0] && f.length >= fence.length) fence = undefined
      return false
    }
    return on && !fence && filled(l) && !isMark(l)
      && !/^[ \t]*[-*_=][-*_= ]+$/.test(l) // 区切り
      && !/^ {4}/.test(l) && !/^ *\t/.test(l) && !/^[ \t]*[|<]/.test(l) // コード・表・html
  })
}

export const parse = (raw: string[]): Entry[] => raw.map(split)
export const texts = (e: Entry[]): string[] => e.map((x) => x.t)
export function join(e: Entry[]): string[] {
  const ok = allowed(texts(e))
  return e.map((x, i) => {
    if (!x.c || !ok[i]) return x.t
    const n = prefix(x.t)
    return `${x.t.slice(0, n)}<time datetime="${x.c}"></time>${x.t.slice(n)}`
  })
}

/** 一番新しく書いた行。同じ時刻なら下の行。時刻がどこにも無ければ -1 */
export function latest(e: Entry[]): number {
  const ok = allowed(texts(e))
  let at = -1
  e.forEach((x, i) => { if (ok[i] && x.c && (at < 0 || x.c >= e[at].c!)) at = i })
  return at
}

/** 消えた行の時刻の控え。元に戻した・動かした行に使う（null = 時刻が無かった） */
export type Gone = Map<string, string | null>

/** 中身が lines になった時の、行ごとの時刻。変わらない行・書き換えた行は前のまま、新しい行は now */
export function update(prev: Entry[], lines: string[], now: string, gone: Gone = new Map()): Entry[] {
  const hunks = diff(texts(prev), lines)
  for (const h of hunks) {
    for (let k = h.a; k < h.a + h.an; k++) if (filled(prev[k].t)) gone.set(prev[k].t, prev[k].c ?? null)
  }
  const out: Entry[] = []
  let a = 0
  const keep = (to: number) => { while (a < to) { out.push({ t: lines[out.length], c: prev[a].c }); a++ } }
  for (const h of hunks) {
    keep(h.a)
    let n = 0
    for (let k = 0; k < h.bn; k++) {
      const l = lines[h.b + k]
      let p: Entry | undefined
      if (h.an === h.bn) p = prev[h.a + k]
      else { // 行が増減した所では、同じ字で始まる行を、書き換えた行とみなす
        const first = [...l][0]
        for (let j = n; first !== undefined && j < h.an; j++) {
          if (prev[h.a + j].t.startsWith(first)) { p = prev[h.a + j]; n = j + 1; break }
        }
      }
      const c = !filled(l) ? undefined
        : gone.has(l) ? gone.get(l) ?? undefined
        : p && filled(p.t) ? p.c
        : now
      out.push({ t: l, c })
    }
    a = h.a + h.an
  }
  keep(prev.length)
  return out
}
