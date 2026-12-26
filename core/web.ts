// 網（webbing）。言葉と線。ファイルとしては画像（PNG）で、その中に網のデータも入れる。
// 画像の中の形は webbing アプリと同じなので、画像を webbing でも開ける
import * as dates from './dates.ts'
import { edgeEnds, findHops, hopPath, KINDS, type LinkKind, type Pt, type Seg } from './edge.ts'
import type { Rect } from './place.ts'
import { filled } from './text.ts'

export interface Word { id: number; x: number; y: number; text: string; /** 元の所。「2026-12-24#3」か「2026-12-w4」 */ ref?: string; /** 背景の色 1〜8 */ fill?: number }
/** 線：から、まで、種類（KINDS の番号）、色 1〜8（0 = 種類ごとの色）、線の文字 */
export type Line = [from: number, to: number, kind: number, color: number, label: string]
export interface Net { title: string; words: Word[]; lines: Line[] }
export type { Rect } from './place.ts'

/** 新しく選べる種類。1〜5 のキーの並びと同じ */
export const NEW_KINDS: LinkKind[] = ['line', 'arrow', 'double', 'dashed', 'part']
/** 種類ごとの、いつもの色（webbing の初めの色と同じ）。無ければ灰 */
export const lineColor = (l: Line): number => l[3] || ({ arrow: 6, dashed: 4, double: 1, part: 5 } as Partial<Record<LinkKind, number>>)[KINDS[l[2]]] || 0
export interface Wire { a: Pt; b: Pt; ends: ReturnType<typeof edgeEnds>; d: string }
/** 線の形。箱の縁から縁まで。交差する所は小さな弧で越える */
export function wires(lines: Line[], at: Map<number, Rect>): (Wire | undefined)[] {
  const base = lines.map((l) => {
    const p = at.get(l[0]), q = at.get(l[1])
    if (!p || !q) return
    const A = { x: p.x + p.w / 2, y: p.y + p.h / 2 }, B = { x: q.x + q.w / 2, y: q.y + q.h / 2 }, len = Math.hypot(B.x - A.x, B.y - A.y) || 1, ux = (B.x - A.x) / len, uy = (B.y - A.y) / len
    const edge = (r: Rect) => Math.min(ux ? r.w / 2 / Math.abs(ux) : Infinity, uy ? r.h / 2 / Math.abs(uy) : Infinity) + 4
    let s = edge(p), e = len - edge(q)
    if (e < s) s = e = (s + e) / 2 // 箱が近すぎる
    const a = { x: A.x + ux * s, y: A.y + uy * s }, b = { x: A.x + ux * e, y: A.y + uy * e }
    return { a, b, ends: edgeEnds(KINDS[l[2]] ?? 'line', a, b, Math.min(1, (e - s) / 18)) }
  })
  const segs: Seg[] = base.flatMap((w, i) => (w ? [{ key: String(i).padStart(5, '0'), a: w.ends.start, b: w.ends.end, ends: [String(lines[i][0]), String(lines[i][1])] }] : []))
  const hops = findHops(segs)
  return base.map((w, i) => w && { ...w, d: hopPath(w.ends.start, w.ends.end, hops.get(String(i).padStart(5, '0')) ?? []) })
}

/** 網の画像の名前。直すたびに新しい画像になる（添付は書き換えない） */
export const WEB = /^web-\d{4}-\d\d-\d\d(-\d+)?\.png$/

// ---- 元の所 ----
export const refTo = (r: string) => { const [n, id] = r.split('#'); return `${n}.md${id ? `#${id}` : ''}` }
export const refName = (r: string) => { const [n, id] = r.split('#'); return id ? `${n}(${id})` : n }
/** 画面に出す短い名前：12-24(3) */
export const refLabel = (r: string) => (dates.kind(r.split('#')[0]) === 'day' ? refName(r).slice(5) : refName(r))

// ---- md の1行 ----
const LINE = String.raw`\[web[^\]]*\]\(attachments/FILE\)(?: \[[^\]]*\]\([0-9a-z-]+\.md(?:#r?\d+)?\))*`
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** 網の画像へのリンクと、使った元の所 */
export function webLine(n: Net, file: string): string {
  const title = n.title.replace(/[[\]\\\r\n]/g, ' ').trim()
  const refs = [...new Set(n.words.flatMap((w) => w.ref ?? []))]
  return [`[web${title ? `:${title}` : ''}](attachments/${file})`, ...refs.map((r) => `[${refName(r)}](${refTo(r)})`)].join(' ')
}
/** 前の画像を指している所を、新しい1行に。同じ行のほかの字は残す */
export function swapLine(text: string, old: string, line: string): string {
  return text.replace(new RegExp(LINE.replace('FILE', esc(old)), 'g'), () => line)
}

// ---- 画像の中のデータ ----
interface Compact { v: 3; t: string; n: [number, number, string, number, number, string?][]; l: [number, number, number, string?, number?][]; s: [] }
const enc = new TextEncoder(), dec = new TextDecoder()
const through = async (b: Uint8Array, s: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(s as ReadableWritablePair)).arrayBuffer())
async function pack(n: Net): Promise<string> {
  const at = new Map(n.words.map((w, i) => [w.id, i]))
  const c: Compact = {
    v: 3, t: n.title, n: n.words.map((w) => (w.ref ? [Math.round(w.x), Math.round(w.y), w.text, 0, w.fill ?? 0, w.ref] : [Math.round(w.x), Math.round(w.y), w.text, 0, w.fill ?? 0])),
    l: n.lines.flatMap(([a, b, k, c, t]): Compact['l'] => (at.has(a) && at.has(b) ? [c || t ? [at.get(a)!, at.get(b)!, k, t, c] : [at.get(a)!, at.get(b)!, k]] : [])), s: [],
  }
  let s = ''
  const z = await through(enc.encode(JSON.stringify(c)), new CompressionStream('deflate-raw'))
  for (let i = 0; i < z.length; i += 0x8000) s += String.fromCharCode(...z.subarray(i, i + 0x8000))
  return `z${btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}
async function unpack(t: string): Promise<Net | undefined> {
  const raw = Uint8Array.from(atob(t.slice(1).replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0))
  const c = JSON.parse(dec.decode(t[0] === 'z' ? await through(raw, new DecompressionStream('deflate-raw')) : raw)) as Compact
  if (c.v !== 3 || !Array.isArray(c.n)) return
  return {
    title: String(c.t ?? ''), words: c.n.map(([x, y, text, , fill, ref], id) => ({ id, x: +x || 0, y: +y || 0, text: String(text ?? ''), ref: typeof ref === 'string' && dates.kind(ref.split('#')[0]) ? ref : undefined, fill: (fill > 0 && fill < 9 && fill) || undefined })),
    lines: (c.l ?? []).filter(([a, b]) => c.n[a] && c.n[b] && a !== b).map(([a, b, k, t, c]) => [a, b, KINDS[+k] ? +k : 0, +(c ?? 0) || 0, String(t ?? '')]),
  }
}
function crc(b: Uint8Array): number {
  let c = 0xffffffff
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 }
  return (c ^ 0xffffffff) >>> 0
}
/** PNG の終わりのすぐ前に、iTXt「webbing」で入れる */
export async function embed(png: Uint8Array, n: Net): Promise<Uint8Array> {
  const body = enc.encode(`iTXtwebbing\0\0\0\0\0${await pack(n)}`), out = new Uint8Array(png.length + body.length + 8), v = new DataView(out.buffer), end = png.length - 12
  out.set(png.subarray(0, end))
  v.setUint32(end, body.length - 4)
  out.set(body, end + 4)
  v.setUint32(end + 4 + body.length, crc(body))
  out.set(png.subarray(end), end + body.length + 8)
  return out
}
/** 網の画像でなければ undefined */
export async function extract(png: Uint8Array): Promise<Net | undefined> {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength)
  if (png.length < 20 || v.getUint32(0) !== 0x89504e47) return
  for (let p = 8; p + 12 <= png.length;) {
    const len = v.getUint32(p), type = dec.decode(png.subarray(p + 4, p + 8))
    if (type === 'iTXt') {
      const m = /^webbing\0..[^\0]*\0[^\0]*\0([\s\S]+)$/.exec(dec.decode(png.subarray(p + 8, p + 8 + len)))
      if (m) return unpack(m[1]).catch(() => undefined)
    }
    p += 12 + len
  }
}
export const empty = (n: Net) => !n.words.some((w) => filled(w.text))
