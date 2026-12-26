// スマホの側から、PC と中身を合わせる。決まりは docs/SYNC.md
// 順番：番号と添付の名前のぶつかりを、スマホの中で直す → 1つずつ合わせて送る → 添付
import * as dates from './dates.ts'
import type { Manual } from './host.ts'
import { mergeFile, renumber, rewrite, type Renames } from './merge.ts'
import type { Store } from './store.ts'
import { WEB } from './web.ts'

const enc = new TextEncoder()
export const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b as ArrayBuffer), (x) => x.toString(16).padStart(2, '0')).join('')
export const hashOf = async (b: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))
export const hash = (t: string) => hashOf(enc.encode(t))

/** 片方の置き場所。名前 → 中身のハッシュ（SHA-256） */
export interface Side {
  hashes(): Promise<Record<string, string>>
  read(name: string): Promise<string | null>
  attachments(): Promise<Record<string, string>>
  attachRead(name: string, from: number): Promise<{ data: Uint8Array; size: number }>
  /** 続きから足していき、last で置く。同じ名前があれば、中身が was の時だけ置き換える。置けたら true */
  attachWrite(name: string, from: number, data: Uint8Array, last: boolean, was?: string): Promise<boolean>
  manual(m: Manual): Promise<string | null>
  /** null = 初めの形に戻す */
  saveManual(m: Manual, text: string | null): Promise<void>
}
export interface Remote extends Side {
  /** PC の今の中身のハッシュが was の時だけ書く（null = 無いはず） */
  write(name: string, text: string, was: string | null): Promise<boolean>
  /** PC が、このスマホから最後に受け取った中身のハッシュ */
  got(name: string): Promise<string | null>
}
/** 前に合わせた時の中身など、スマホが取っておくもの */
export interface Keep { read(key: string): Promise<string | null>; write(key: string, text: string | null): Promise<void> }

export const PART = 512 * 1024
class Again extends Error {}
const MANUALS: Manual[] = ['toc', 'writing']
const layer = { index: 0, year: 1, month: 2, week: 3, day: 4 } as Record<string, number>

async function copy(from: Side, name: string, to: Side, as = name, was?: string): Promise<boolean> {
  for (let at = 0; ;) {
    const { data, size } = await from.attachRead(name, at)
    if (!data.length && at < size) throw new Error(`${name} を読めませんでした`)
    const last = at + data.length >= size
    const ok = await to.attachWrite(as, at, data, last, was)
    if (last) return ok
    at += data.length
  }
}

export class Sync {
  private index: Record<string, string> = {} // 名前 → 前に合わせた中身のハッシュ
  constructor(private store: Store, private local: Side, private keep: Keep) {}

  /** 1回合わせる。スマホか PC の中身が変わったら true */
  async run(remote: Remote): Promise<boolean> {
    for (let i = 0; ; i++) {
      try { return await this.once(remote) } catch (e) {
        // 合わせている間に PC で書かれた。はじめから
        if (!(e instanceof Again) || i >= 8) throw e
        await new Promise((r) => setTimeout(r, 20 + i * 60))
      }
    }
  }
  private async base(name: string): Promise<string | undefined> {
    return this.index[name] === undefined ? undefined : await this.keep.read(`base-${name}`) ?? undefined
  }
  private async setBase(name: string, text: string): Promise<void> {
    const h = await hash(text)
    if (this.index[name] === h) return
    // 中身を先に書く。途中で切れても、次に同じ所を通って直る
    await this.keep.write(`base-${name}`, text)
    this.index[name] = h
    await this.keep.write('index', JSON.stringify(this.index))
  }
  /** 前に途中で切れた「番号の付け替え」を、最後までやる */
  private async finish(): Promise<void> {
    const j = await this.keep.read('journal')
    if (j === null) return
    for (const [name, { was, now }] of Object.entries(JSON.parse(j) as Record<string, { was: string; now: string }>)) await this.store.save(name, was, now)
    await this.keep.write('journal', null)
  }

  /** スマホで新しく書いた行の、番号・リンク・添付の名前を直す。途中で切れても、次に最後までやる */
  private async fix(names: Map<string, Renames>, moved: Map<string, string>, bases: Record<string, string | undefined> = {}): Promise<void> {
    const plan: Record<string, { was: string; now: string }> = {}, L = await this.local.hashes()
    for (const n of Object.keys(L)) {
      if (L[n] === this.index[n]) continue
      const was = await this.store.read(n)
      if (was === null) continue
      const now = rewrite(n, n in bases ? bases[n] : await this.base(n), was, names, moved)
      if (now !== was) plan[n] = { was, now }
    }
    if (!Object.keys(plan).length) return
    await this.keep.write('journal', JSON.stringify(plan))
    await this.finish()
  }
  /** 前に、送った所で切れた。PC に届いていたら、スマホにも同じ中身を入れて、そこから続ける */
  private async resume(remote: Remote): Promise<void> {
    const j = await this.keep.read('sent')
    if (j === null) return
    const { name, was, now } = JSON.parse(j) as { name: string; was: string | null; now: string }
    if (await remote.got(name) === await hash(now)) {
      // その後にスマホで付いた番号が、PC から来た番号とぶつかっていたら、先に直す
      const l = await this.store.read(name)
      if (l !== null && dates.kind(name) === 'day') {
        const to = renumber(was ?? undefined, now, l)
        if (to.size) await this.fix(new Map([[name, to]]), new Map(), { [name]: was ?? undefined })
      }
      await this.store.save(name, was, now, true)
      await this.setBase(name, now)
    }
    await this.keep.write('sent', null)
  }

  private async once(remote: Remote): Promise<boolean> {
    this.index = JSON.parse(await this.keep.read('index') ?? '{}')
    await this.finish()
    await this.resume(remote)
    await this.store.idle()
    const R = await remote.hashes(), RA = await remote.attachments(), LA = await this.local.attachments()
    let L = await this.local.hashes()
    const order = (o: Record<string, string>[]) => [...new Set(o.flatMap(Object.keys))].filter((n) => dates.kind(n))
      .sort((a, b) => layer[dates.kind(a)!] - layer[dates.kind(b)!] || (a < b ? -1 : 1))

    // ---- 同じ名前で中身が違う添付：スマホのを -2 にする ----
    // 網の画像だけは、直すと同じ名前のまま書き換わる。前に合わせた時から片方だけが変わっていれば、新しいほうを使う
    const files: Record<string, string> = JSON.parse(await this.keep.read('files') ?? '{}'), mine = new Set<string>(), twins = new Map<string, string>()
    const moved = new Map<string, string>()
    for (const [n, h] of Object.entries(LA)) {
      if (RA[n] === undefined || RA[n] === h) continue
      if (WEB.test(n) && files[n] !== undefined) {
        if (RA[n] === files[n]) { mine.add(n); continue }
        if (h === files[n]) continue
      }
      const dot = n.lastIndexOf('.'), [stem, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, '']
      for (let i = 2; ; i++) {
        const as = `${stem}-${i}${ext}`
        if ((LA[as] ?? h) !== h || (RA[as] ?? h) !== h) continue
        if (LA[as] === undefined && !await copy(this.local, n, this.local, as)) continue
        LA[as] = h
        if (WEB.test(n)) twins.set(n, as)
        if (!WEB.test(n) || files[n] === undefined) moved.set(n, as)
        break
      }
    }
    // ---- 両方が別々に付けた同じ番号：スマホの新しいほうを、次の空いた番号にする ----
    const names = new Map<string, Renames>()
    const both = order([L]).filter((n) => R[n] !== undefined && R[n] !== L[n] && L[n] !== this.index[n] && R[n] !== this.index[n])
    const theirs = new Map<string, string>()
    for (const n of both) {
      const r = await remote.read(n), l = await this.store.read(n)
      if (r === null || l === null) throw new Again()
      theirs.set(n, r)
      if (dates.kind(n) !== 'day') continue
      const to = renumber(await this.base(n), r, l)
      if (to.size) names.set(n, to)
    }
    if (names.size || moved.size) {
      await this.fix(names, moved)
      L = await this.local.hashes()
    }

    // ---- 両方で直した網：スマホの -2 へのリンクを、元のリンクの隣に置く（別々に作った網なら、上で指す先が直っている） ----
    for (const [n, as] of twins) {
      const all = Object.keys(L), has = async (f: string, x: string) => (await this.store.read(f))?.includes(`](attachments/${x})`) ?? false
      if ((await Promise.all(all.map((f) => has(f, as)))).some(Boolean)) continue
      const put = (t: string) => t.replace(`](attachments/${n})`, `](attachments/${n}) [web](attachments/${as})`)
      for (const f of all) if (await has(f, n)) {
        if (dates.kind(f) === 'day') await this.store.editDay(f, (e) => e.map((x) => ({ ...x, t: put(x.t) }))); else await this.store.editUpper(f, (l) => l.map(put))
      }
    }
    if (twins.size) L = await this.local.hashes()

    // ---- 1つずつ合わせる ----
    let changed = false
    for (const n of order([L, R])) {
      if (L[n] !== undefined && L[n] === R[n] && L[n] === this.index[n]) continue
      const l = await this.store.read(n)
      if (l !== null && await hash(l) === R[n]) { await this.setBase(n, l); continue }
      let r: string | null = null
      if (R[n] !== undefined) {
        r = theirs.get(n) ?? await remote.read(n)
        if (r === null || await hash(r) !== R[n]) throw new Again()
      }
      const o = await this.base(n)
      // 番号を直した後に、また書かれてぶつかった
      if (r !== null && l !== null && dates.kind(n) === 'day' && renumber(o, r, l).size) throw new Again()
      const m = r === null ? l! : l === null ? r : mergeFile(n, o, r, l)
      if (m !== r) {
        if (m !== l) await this.keep.write('sent', JSON.stringify({ name: n, was: l, now: m }))
        if (!await remote.write(n, m, R[n] ?? null)) throw new Again()
      }
      // 送っている間にスマホで書かれた分は、残して足す
      if (m !== l) await this.store.save(n, l, m, true)
      await this.setBase(n, m)
      if (m !== r && m !== l) await this.keep.write('sent', null)
      changed = true
    }

    // ---- マニュアル ----
    for (const k of MANUALS) {
      const l = await this.local.manual(k), r = await remote.manual(k), n = `manual-${k}`
      if (l === r) { if (l !== null) await this.setBase(n, l); continue }
      const o = await this.base(n)
      // 片方が初めの形に戻し、もう片方はそのまま
      if (o !== undefined && (l ?? o) === o && (r ?? o) === o) {
        await (l === null ? remote : this.local).saveManual(k, null)
        delete this.index[n]
        await this.keep.write('index', JSON.stringify(this.index))
        changed = true
        continue
      }
      const m = r === null ? l! : l === null ? r : mergeFile(n, o, r, l)
      if (m !== r) await remote.saveManual(k, m)
      if (m !== l) await this.local.saveManual(k, m)
      await this.setBase(n, m)
      changed = true
    }

    // ---- 添付 ----
    for (const [n, h] of Object.entries(LA)) if (RA[n] === undefined) { if (!await copy(this.local, n, remote)) throw new Again(); RA[n] = h; changed = true }
    // PC が前の版だと、書き換えを断る。その時は、両方そのままにしておく
    for (const n of mine) if (await copy(this.local, n, remote, n, RA[n])) { RA[n] = LA[n]; changed = true }
    for (const [n, h] of Object.entries(RA)) if (LA[n] !== h && !mine.has(n)) { if (!await copy(remote, n, this.local, n, LA[n])) throw new Again(); LA[n] = h; changed = true }
    const next = Object.fromEntries(Object.entries(RA).filter(([n, h]) => WEB.test(n) && LA[n] === h))
    for (const n of mine) next[n] ??= files[n]
    if (JSON.stringify(next) !== JSON.stringify(files)) await this.keep.write('files', JSON.stringify(next))
    return changed
  }
}
