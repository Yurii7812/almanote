// 前に合わせた中身（base）と、2つの新しい中身（a = PC、b = スマホや書きかけ）を1つにする。決まりは docs/SYNC.md
// どちらかで足した行は、必ず残す。「新しいほうを取る」はしない
import * as dates from './dates.ts'
import { diff } from './diff.ts'
import * as doc from './doc.ts'
import { split } from './stamp.ts'
import { filled, toLines, toText } from './text.ts'

interface Region { from: number; to: number; a?: string[]; b?: string[] }

/** base のどこを、どちらがどう変えたか。両方が触った所は1つにまとめる */
function regions(base: string[], a: string[], b: string[]): Region[] {
  const ha = diff(base, a), hb = diff(base, b)
  const out: Region[] = []
  let i = 0, j = 0, da = 0, db = 0 // da = ここまでの a と base の行のずれ
  while (i < ha.length || j < hb.length) {
    const x = ha[i], y = hb[j]
    const first = !y || (x && (x.a < y.a || (x.a === y.a && x.an <= y.an))) ? x : y
    const from = first.a
    let to = first.a + first.an
    let i1 = i, j1 = j
    // 重なる所をまとめる。すぐ後ろへの書き足しは、こちらも書き足している時だけ（書き換えただけの行の後ろなら、別の所）
    let grown = false
    const joins = (h: { a: number; an: number } | undefined) =>
      h !== undefined && (h.a < to || (h.a === from && h.an === 0 && to === from) || (h.an === 0 && h.a === to && grown))
    const take = (h: { a: number; an: number; bn: number }) => { to = Math.max(to, h.a + h.an); grown ||= h.bn > h.an }
    if (first === x) take(ha[i1++]); else take(hb[j1++])
    for (let more = true; more;) {
      more = false
      while (joins(ha[i1])) { take(ha[i1++]); more = true }
      while (joins(hb[j1])) { take(hb[j1++]); more = true }
    }
    const shift = (h: typeof ha, s: number, e: number) => h.slice(s, e).reduce((n, k) => n + k.bn - k.an, 0)
    const na = da + shift(ha, i, i1), nb = db + shift(hb, j, j1)
    out.push({
      from, to,
      a: i1 > i ? a.slice(from + da, to + na) : undefined,
      b: j1 > j ? b.slice(from + db, to + nb) : undefined,
    })
    da = na; db = nb; i = i1; j = j1
  }
  return out
}

/** 両方が触った所で、mine に残すもの：足した行と、もう片方が消していない行。目印と空行は、消されていても残す */
function kept(base: string[], mine: string[], other: string[], first: boolean): string[] {
  const gone = new Set<number>()
  for (const k of diff(base, other)) for (let i = k.a; i < k.a + k.an; i++) gone.add(i)
  const out: string[] = []
  let i = 0
  for (const k of [...diff(base, mine), { a: base.length, an: 0, b: mine.length, bn: 0 }]) {
    for (; i < k.a; i++) {
      if (gone.has(i) ? !filled(base[i]) || doc.isMark(base[i]) : first) out.push(base[i])
    }
    out.push(...mine.slice(k.b, k.b + k.bn))
    i = k.a + k.an
  }
  return out
}

interface Chunk { time: string; lines: string[] }
const lead = (l: string) => !filled(l) || doc.isRule(l) || doc.isMark(l)

/** 空行で区切られた文ごとに分ける。前にある空行・区切り・目印は次の文に付き、時刻の無い文はすぐ上の文に付いていく */
function chunks(lines: string[]): Chunk[] {
  const out: Chunk[] = []
  let i = 0
  while (i < lines.length) {
    const from = i
    while (i < lines.length && lead(lines[i])) i++
    while (i < lines.length && !lead(lines[i])) i++
    const part = lines.slice(from, i)
    const time = part.map((l) => split(l).c).find((c) => c !== undefined)
    const last = out[out.length - 1]
    if (time === undefined && last) last.lines.push(...part)
    else out.push({ time: time ?? '', lines: part })
  }
  return out
}
const words = (l: string[]) => l.filter((x) => !lead(x)).join('\n')

function byTime(a: string[], b: string[]): string[] {
  const x = chunks(a), y = chunks(b)
  const have = new Set(x.map((c) => words(c.lines)))
  const rest = y.filter((c) => words(c.lines) === '' ? c.lines.some(doc.isMark) || (c.lines.some(doc.isRule) && !a.some(doc.isRule)) : !have.has(words(c.lines)))
  const out: string[] = []
  const put = (c: Chunk, joined: boolean) => {
    const above = out[out.length - 1]
    if (joined && filled(above) && !doc.isMark(above) && filled(c.lines[0])) out.push('')
    out.push(...c.lines)
  }
  let i = 0, j = 0, side = 0
  while (i < x.length || j < rest.length) {
    const s = j >= rest.length || (i < x.length && x[i].time <= rest[j].time) ? 1 : 2
    put(s === 1 ? x[i++] : rest[j++], side !== 0 && side !== s)
    side = s
  }
  // 区切りが2本続いたら1本に
  let ruled = false
  return out.filter((l) => {
    if (doc.isRule(l)) { if (ruled) return false; ruled = true } else if (filled(l) && !doc.isMark(l)) ruled = false
    return true
  })
}

/** 時刻の無い所（目次・週から上）。PC の、スマホの、の順。まったく同じ行は1つにする */
function inOrder(a: string[], b: string[]): string[] {
  const have = new Set(a.filter(filled))
  const rest = b.filter((l) => !have.has(l))
  if (!rest.some(filled)) return a
  const out = [...a]
  while (out.length && !filled(out[out.length - 1])) out.pop()
  while (rest.length && !filled(rest[0])) rest.shift()
  return [...out, ...rest]
}

export function merge3(base: string[], a: string[], b: string[], join: (a: string[], b: string[]) => string[]): string[] {
  const out: string[] = []
  let at = 0
  for (const r of regions(base, a, b)) {
    out.push(...base.slice(at, r.from))
    if (r.a && r.b) {
      if (r.a.length === r.b.length && r.a.every((l, i) => l === r.b![i])) out.push(...r.a)
      else {
        const o = base.slice(r.from, r.to)
        out.push(...join(kept(o, r.a, r.b, true), kept(o, r.b, r.a, false)))
      }
    } else out.push(...(r.a ?? r.b)!)
    at = r.to
  }
  out.push(...base.slice(at))
  return out
}

/** 合わせたことで文のすぐ下に「---」が来たら（md では見出しになる）、空行を挟む */
function airRules(m: string[], a: string[], b: string[]): string[] {
  const pair = (l: string[], i: number) => `${l[i - 1]}\n${l[i]}`
  const was = new Set([a, b].flatMap((l) => l.flatMap((x, i) => (i && doc.isRule(x) && filled(l[i - 1]) ? [pair(l, i)] : []))))
  return m.flatMap((x, i) => (i && doc.isRule(x) && filled(m[i - 1]) && !was.has(pair(m, i)) ? ['', x] : [x]))
}

/** 共通の行だけ。前に合わせた中身が無い時の base にする */
function common(a: string[], b: string[]): string[] {
  const out: string[] = []
  let i = 0
  for (const h of diff(a, b)) { out.push(...a.slice(i, h.a)); i = h.a + h.an }
  return [...out, ...a.slice(i)]
}

interface Parts { yaml: string[]; title: string; parent: string[]; toc: string[]; body: string[] }
/** 日・週などを、一番上・目次・本文に分ける */
function parts(lines: string[]): Parts {
  const { yaml, last } = doc.head(lines)
  const title = last > yaml && lines[yaml].startsWith('# ') ? lines[yaml] : ''
  const parent = lines.slice(yaml + (title ? 1 : 0), last)
  const rest = lines.slice(last)
  const j = rest.indexOf(doc.JOURNAL)
  return j < 0
    ? { yaml: lines.slice(0, yaml), title, parent, toc: [], body: rest }
    : { yaml: lines.slice(0, yaml), title, parent, toc: rest.slice(0, j), body: rest.slice(j) }
}

function mergeYaml(base: string[], a: string[], b: string[]): string[] {
  if (!a.length || !b.length) return a.length ? a : b
  const inner = (y: string[]) => y.slice(1, -1).filter((l) => !l.startsWith('created:'))
  const made = [...a, ...b].filter((l) => l.startsWith('created:')).map((l) => l.slice(8).trim()).filter(Boolean)
  // 日付だけのものは、その日の始まり。時差が違っても、本当の早さで比べる
  const at = (s: string) => { const t = Date.parse(s.length === 10 ? `${s}T00:00:00` : s); return Number.isNaN(t) ? Infinity : t }
  const first = made.sort((x, y) => at(x) - at(y))[0]
  return ['---', ...(first ? [`created: ${first}`] : []), ...merge3(inner(base), inner(a), inner(b), inOrder), '---']
}
function mergeTitle(name: string, base: string, a: string, b: string): string {
  if (a === b || b === base || !b) return a
  if (a === base || !a) return b
  const t = `# ${dates.title(name)}`
  const extra = (s: string) => s.startsWith(t) ? s.slice(t.length).trim() : s.replace(/^# /, '')
  if (!extra(b) || extra(a).includes(extra(b))) return a
  return extra(a) ? `${a} ${extra(b)}` : b
}

function mergeToc(base: string[], a: string[], b: string[]): string[] {
  const m = merge3(base, a, b, inOrder)
  const items = m.map(doc.item).filter((x) => x !== undefined)
  const rest = m.filter((l) => filled(l) && l !== doc.TOC && !doc.item(l))
  if (!items.length && !rest.length) return ['']
  for (const x of [a, b]) if (m.length === x.length && m.every((l, i) => l === x[i])) return x
  const seen = new Set<string>()
  const list = items.map((x, i) => ({ x, i })).sort((p, q) => p.x.id - q.x.id || p.i - q.i).map((p) => p.x)
    .filter((x) => { const k = `${x.id} ${x.text}`; if (seen.has(k)) return false; seen.add(k); return true })
  return ['', doc.TOC, '', ...doc.fixIndent(list).map((x) => doc.itemLine(x.id, x.ind, x.text)), ...(rest.length ? ['', ...rest] : []), '']
}

function mergeSections(base: string[], a: string[], b: string[]): string[] {
  const cut = (l: string[]) => {
    const s = doc.sections(l)
    return { top: l.slice(0, s[0]?.at ?? l.length), map: new Map(s.map((x, i) => [x.name, l.slice(x.at, s[i + 1]?.at ?? l.length)])) }
  }
  const o = cut(base), x = cut(a), y = cut(b)
  let out = merge3(o.top, x.top, y.top, inOrder)
  const names = [...new Set([...x.map.keys(), ...y.map.keys()])].sort()
  names.forEach((n, i) => {
    const p = x.map.get(n), q = y.map.get(n)
    // 片方に見出しが無い時は、消されたとは考えない
    let s = p && q ? merge3(o.map.get(n) ?? common(p, q), p, q, inOrder) : (p ?? q)!
    if (i < names.length - 1 || filled(s[s.length - 1])) {
      s = [...s]
      while (s.length && !filled(s[s.length - 1])) s.pop()
      if (i < names.length - 1) s.push('')
    }
    if (out.length && filled(out[out.length - 1])) out = [...out, '']
    out.push(...s)
  })
  return out
}

/** 1つのファイルを合わせる。a の行を先に置く */
export function mergeFile(name: string, base: string | undefined, a: string, b: string): string {
  if (a === b || b === base) return a
  if (a === base) return b
  const la = toLines(a), lb = toLines(b)
  const k = dates.kind(name)
  if (!k || k === 'note') return toText(merge3(base === undefined ? common(la, lb) : toLines(base), la, lb, inOrder))
  const pa = parts(la), pb = parts(lb)
  const po = base === undefined
    ? { yaml: common(pa.yaml, pb.yaml), title: '', parent: [], toc: common(pa.toc, pb.toc), body: common(pa.body, pb.body) }
    : parts(toLines(base))
  return toText([
    ...mergeYaml(po.yaml, pa.yaml, pb.yaml),
    ...[mergeTitle(name, po.title, pa.title, pb.title)].filter(Boolean),
    ...(pa.parent.length ? pa.parent : pb.parent),
    ...(k === 'day' ? [...mergeToc(po.toc, pa.toc, pb.toc), ...airRules(merge3(po.body, pa.body, pb.body, byTime), pa.body, pb.body)] : mergeSections(po.body, pa.body, pb.body)),
  ])
}

/** 番号の付け替え。'3' → 4、'r1' → 'r2' */
export type Renames = Map<string, string>
const ids = (text: string) => new Set([...text.matchAll(/<a id="(r?\d+)"><\/a>/g)].map((m) => m[1]))

/** 両方が別々に同じ番号を付けていたら、b の新しいほうを次の空いた番号にする */
export function renumber(base: string | undefined, a: string, b: string): Renames {
  if (a === b || a === base || b === base) return new Map()
  const ia = ids(a), ib = ids(b)
  const io = base === undefined ? ids(toText(common(toLines(a), toLines(b)))) : ids(base)
  const out: Renames = new Map()
  for (const r of ['', 'r']) {
    const mine = (s: Set<string>) => [...s].filter((x) => x.startsWith('r') === (r === 'r')).map((x) => +x.slice(r.length))
    const refs = r ? [] : [...toLines(a), ...toLines(b)].map((l) => doc.item(l)?.id ?? 0)
    let max = Math.max(0, ...mine(ia), ...mine(ib), ...refs)
    for (const n of mine(ib).sort((x, y) => x - y)) {
      const id = r + n
      if (!io.has(id) && ia.has(id)) out.set(id, r + ++max)
    }
  }
  return out
}

/** b の新しい行の中の番号とリンクを、付け替えた番号に直す。files は「日 → 付け替え」、attach は「添付の名前 → 新しい名前」 */
export function rewrite(name: string, base: string | undefined, b: string, files: Map<string, Renames>, attach: Map<string, string> = new Map()): string {
  if (!files.size && !attach.size) return b
  const left = new Map<string, number>()
  for (const l of base === undefined ? [] : toLines(base)) left.set(l, (left.get(l) ?? 0) + 1)
  const own = files.get(name)
  return toText(toLines(b).map((l) => {
    const n = left.get(l) ?? 0
    if (n > 0) { left.set(l, n - 1); return l } // 前からある行
    if (own) {
      l = l.replace(/<a id="(r?\d+)"><\/a>/g, (m, id) => own.has(id) ? `<a id="${own.get(id)}"></a>` : m)
      const it = doc.item(l)
      if (it && own.has(String(it.id))) l = doc.itemLine(+own.get(String(it.id))!, it.ind, it.text)
    }
    l = l.replace(/\[([^\]]*)\]\((\d{4}-\d\d-\d\d)\.md#(r?\d+)\)/g, (m, t: string, d: string, id: string) => {
      const to = files.get(d)?.get(id)
      return to ? `[${t === `${d}(${id})` ? `${d}(${to})` : t}](${d}.md#${to})` : m
    })
    return l.replace(/\]\(attachments\/([^)]+)\)/g, (m, f: string) => attach.has(f) ? `](attachments/${attach.get(f)})` : m)
  }))
}
