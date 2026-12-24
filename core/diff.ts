// 行ごとの差分。Neovim（xdiff）と同じ所を「変わった」と言うように、git の作りに合わせる
/** 前の [a, a+an) が、後の [b, b+bn) になった（0から数える） */
export interface Hunk { a: number; an: number; b: number; bn: number }

/** だいたいの平方根（xdl_bogosqrt） */
function bogosqrt(n: number): number {
  let i = 1
  for (; n > 0; n >>= 2) i <<= 1
  return i
}

/** 比べる前に、相手に無い行（と、多すぎて手がかりにならない行）を「変わった」と決める（xdl_cleanup_records） */
function cleanup(x: string[], other: Map<string, number>, lo: number, hi: number, cx: boolean[]): number[] {
  const mlim = Math.min(bogosqrt(x.length), 1024)
  const dis = new Map<number, number>()
  for (let i = lo; i <= hi; i++) {
    const n = other.get(x[i]) ?? 0
    dis.set(i, n === 0 ? 0 : n >= mlim ? 2 : 1)
  }
  const run = (i: number, step: number): [number, number] => {
    let zero = 0, many = 1
    for (let k = i + step; k >= Math.max(lo, i - 100) && k <= Math.min(hi, i + 100); k += step) {
      const v = dis.get(k)
      if (v === 0) zero++
      else if (v === 2) many++
      else break
    }
    return [zero, many]
  }
  const drop = (i: number): boolean => {
    const [z0, m0] = run(i, -1)
    if (z0 === 0) return false
    const [z1, m1] = run(i, 1)
    if (z1 === 0) return false
    return (m0 + m1) * 4 < m0 + m1 + z0 + z1
  }
  const keep: number[] = []
  for (let i = lo; i <= hi; i++) {
    const v = dis.get(i)
    if (v === 1 || (v === 2 && !drop(i))) keep.push(i)
    else cx[i] = true
  }
  return keep
}

const count = (x: string[]) => {
  const m = new Map<string, number>()
  for (const l of x) m.set(l, (m.get(l) ?? 0) + 1)
  return m
}

/** 変わった行の印 */
function changes(x: string[], y: string[]): [boolean[], boolean[]] {
  const cx = new Array<boolean>(x.length).fill(false)
  const cy = new Array<boolean>(y.length).fill(false)
  let lo = 0
  while (lo < x.length && lo < y.length && x[lo] === y[lo]) lo++
  let tail = 0
  while (tail < Math.min(x.length, y.length) - lo && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++
  const kx = cleanup(x, count(y), lo, x.length - 1 - tail, cx)
  const ky = cleanup(y, count(x), lo, y.length - 1 - tail, cy)
  const rx = kx.map((i) => x[i]), ry = ky.map((j) => y[j])
  const rec = (a0: number, a1: number, b0: number, b1: number): void => {
    while (a0 < a1 && b0 < b1 && rx[a0] === ry[b0]) { a0++; b0++ }
    while (a0 < a1 && b0 < b1 && rx[a1 - 1] === ry[b1 - 1]) { a1--; b1-- }
    if (a0 === a1) { for (let j = b0; j < b1; j++) cy[ky[j]] = true; return }
    if (b0 === b1) { for (let i = a0; i < a1; i++) cx[kx[i]] = true; return }
    const [i, j] = split(rx, ry, a0, a1, b0, b1)
    rec(a0, i, b0, j)
    rec(i, a1, j, b1)
  }
  rec(0, rx.length, 0, ry.length)
  return [cx, cy]
}

/** 両端から進んで、出会った所（xdl_split と同じ順に調べる） */
function split(x: string[], y: string[], a0: number, a1: number, b0: number, b1: number): [number, number] {
  const dmin = a0 - b1, dmax = a1 - b0
  const fmid = a0 - b0, bmid = a1 - b1
  const odd = ((fmid - bmid) & 1) !== 0
  const off = -dmin + 1
  const f = new Array<number>(dmax - dmin + 3).fill(0)
  const b = new Array<number>(dmax - dmin + 3).fill(0)
  let fmin = fmid, fmax = fmid, bmin = bmid, bmax = bmid
  f[fmid + off] = a0
  b[bmid + off] = a1
  for (;;) {
    if (fmin > dmin) f[--fmin - 1 + off] = -1; else ++fmin
    if (fmax < dmax) f[++fmax + 1 + off] = -1; else --fmax
    for (let d = fmax; d >= fmin; d -= 2) {
      let i = f[d - 1 + off] >= f[d + 1 + off] ? f[d - 1 + off] + 1 : f[d + 1 + off]
      let j = i - d
      while (i < a1 && j < b1 && x[i] === y[j]) { i++; j++ }
      f[d + off] = i
      if (odd && bmin <= d && d <= bmax && b[d + off] <= i) return [i, j]
    }
    if (bmin > dmin) b[--bmin - 1 + off] = Infinity; else ++bmin
    if (bmax < dmax) b[++bmax + 1 + off] = Infinity; else --bmax
    for (let d = bmax; d >= bmin; d -= 2) {
      let i = b[d - 1 + off] < b[d + 1 + off] ? b[d - 1 + off] : b[d + 1 + off] - 1
      let j = i - d
      while (i > a0 && j > b0 && x[i - 1] === y[j - 1]) { i--; j-- }
      b[d + off] = i
      if (!odd && fmin <= d && d <= fmax && i <= f[d + off]) return [i, j]
    }
  }
}

/** 変わった行のひと続き（空のこともある） */
class Group {
  start = 0
  end = 0
  constructor(readonly x: string[], readonly c: boolean[]) { while (c[this.end]) this.end++ }
  get empty() { return this.start === this.end }
  next(): boolean {
    if (this.end === this.x.length) return false
    this.start = this.end = this.end + 1
    while (this.c[this.end]) this.end++
    return true
  }
  prev(): void {
    this.start = this.end = this.start - 1
    while (this.start > 0 && this.c[this.start - 1]) this.start--
  }
  up(): boolean {
    if (!(this.start > 0 && this.x[this.start - 1] === this.x[this.end - 1])) return false
    this.c[--this.start] = true
    this.c[--this.end] = false
    while (this.start > 0 && this.c[this.start - 1]) this.start--
    return true
  }
  down(): boolean {
    if (!(this.end < this.x.length && this.x[this.start] === this.x[this.end])) return false
    this.c[this.start++] = false
    this.c[this.end++] = true
    while (this.c[this.end]) this.end++
    return true
  }
}

/** 変わった所を、できるだけ下へ寄せる。もう片方の変更と並ぶ所があれば、そこに置く（xdl_change_compact） */
function compact(x: string[], cx: boolean[], y: string[], cy: boolean[]): void {
  const g = new Group(x, cx), o = new Group(y, cy)
  do {
    if (g.empty) continue
    let size: number, first: number, match: boolean
    do {
      size = g.end - g.start
      match = false
      while (g.up()) o.prev()
      first = g.end
      if (!o.empty) match = true
      while (g.down()) {
        o.next()
        if (!o.empty) match = true
      }
    } while (size !== g.end - g.start)
    if (g.end !== first && match) while (o.empty && g.up()) o.prev()
  } while (g.next() && (o.next(), true))
}

export function diff(x: string[], y: string[]): Hunk[] {
  const [cx, cy] = changes(x, y)
  compact(x, cx, y, cy)
  compact(y, cy, x, cx)
  const out: Hunk[] = []
  let i = 0, j = 0
  while (i < x.length || j < y.length) {
    if (cx[i] || cy[j]) {
      const a = i, b = j
      while (cx[i]) i++
      while (cy[j]) j++
      out.push({ a, an: i - a, b, bn: j - b })
    } else { i++; j++ }
  }
  return out
}
