// スマホと PC のやりとりの包み。道（Wi-Fi・USB）に関係なく、組の鍵で全部を暗号にする（AES-256-GCM）
// 1回 = [鍵の名札 8][iv 12][暗号]。暗号の中 = [JSON の長さ 4][JSON][添付の中身]
// 送り直し：PC が毎回出す合い言葉と、増えていく番号で断る。時計は使わない（ずれていても合うように）
import * as dates from './dates.ts'
import type { Manual } from './host.ts'
import { hash, hex, type Remote, type Side } from './sync.ts'

type Json = Record<string, unknown>
type Bytes = Uint8Array<ArrayBuffer>
const enc = new TextEncoder(), dec = new TextDecoder()
const NONE = new Uint8Array(0)
export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n))
export const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const join = (...a: Uint8Array[]): Bytes => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0))
  let at = 0
  for (const x of a) { out.set(x, at); at += x.length }
  return out
}

export class Key {
  private constructor(readonly id: string, private tag: Bytes, private key: CryptoKey) {}
  /** key は base64url の32バイト */
  static async of(key: string): Promise<Key> {
    const raw = fromB64(key)
    if (raw.length !== 32) throw new Error('鍵が正しくありません')
    const tag = new Uint8Array(await crypto.subtle.digest('SHA-256', join(enc.encode('almanote'), raw))).slice(0, 8)
    return new Key(hex(tag), tag, await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']))
  }
  /** about = 行きか帰りか、どの頼みへの答えか。取り替えを断る */
  async seal(about: string, head: Json, data: Uint8Array = NONE): Promise<Bytes> {
    const j = enc.encode(JSON.stringify(head)), iv = random(12), n = new Uint8Array(4)
    new DataView(n.buffer).setUint32(0, j.length)
    return join(this.tag, iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(about) }, this.key, join(n, j, data))))
  }
  async open(about: string, b: Uint8Array): Promise<{ head: Json; data: Bytes }> {
    const p = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(8, 20), additionalData: enc.encode(about) }, this.key, b.slice(20)))
    const n = new DataView(p.buffer).getUint32(0)
    return { head: JSON.parse(dec.decode(p.subarray(4, 4 + n))) as Json, data: p.slice(4 + n) }
  }
}
export const tagOf = (b: Uint8Array) => hex(b.slice(0, 8))

// ---- スマホの側 ----
export class Client implements Remote {
  private session = ''
  private count = 0
  constructor(private key: Key, private post: (b: Uint8Array) => Promise<Uint8Array>, private name: string) {}
  private async call(op: string, a: Json = {}, data?: Uint8Array): Promise<{ head: Json; data: Bytes }> {
    const id = toB64(random(12))
    const r = await this.key.open(`a ${id}`, await this.post(await this.key.seal('q', { ...a, op, id, s: this.session, n: ++this.count }, data)))
    if (r.head.error) throw new Error(String(r.head.error))
    return r
  }
  /** つなぐ。PC の名前が返る */
  async hello(): Promise<string> {
    const { head } = await this.call('hello', { name: this.name })
    this.session = head.s as string
    return head.name as string
  }
  async hashes() { return (await this.call('hashes')).head.r as Record<string, string> }
  async attachments() { return (await this.call('attachments')).head.r as Record<string, string> }
  async read(name: string) { return (await this.call('read', { name })).head.r as string | null }
  async write(name: string, text: string, was: string | null) { return (await this.call('write', { name, text, was })).head.r as boolean }
  async got(name: string) { return (await this.call('got', { name })).head.r as string | null }
  async attachRead(name: string, from: number) { const r = await this.call('attachRead', { name, from }); return { data: r.data, size: r.head.r as number } }
  async attachWrite(name: string, from: number, data: Uint8Array, last: boolean, was?: string) { return (await this.call('attachWrite', { name, from, last, ...(was === undefined ? {} : { was }) }, data)).head.r as boolean }
  async manual(m: Manual) { return (await this.call('manual', { m })).head.r as string | null }
  async saveManual(m: Manual, text: string | null) { await this.call('saveManual', { m, text }) }
  /** 合わせ終わったことを知らせる（PC の設定に時刻を出すため） */
  async done() { await this.call('done') }
}

// ---- PC の側 ----
export interface Desk extends Side { write(name: string, text: string, was: string | null): Promise<boolean> }
/** 1台分の受け口 */
export class Server {
  private sessions = new Map<string, number>()
  private taken = new Map<string, string>()
  constructor(private key: Key, private desk: () => Desk, private name: string, private on: (what: 'hello' | 'done', phone?: string) => Promise<void>) {}
  /** 鍵の合わないもの・古い送り直しには undefined（何も返さない） */
  async answer(b: Uint8Array): Promise<Uint8Array | undefined> {
    let q: { head: Json; data: Bytes }
    try { q = await this.key.open('q', b) } catch { return }
    const h = q.head, about = `a ${h.id}`
    if (h.op === 'hello') {
      const s = toB64(random(12))
      this.sessions.set(s, 0)
      if (this.sessions.size > 8) this.sessions.delete(this.sessions.keys().next().value!)
      await this.on('hello', String(h.name).slice(0, 60))
      return this.key.seal(about, { s, name: this.name })
    }
    const last = this.sessions.get(h.s as string)
    if (last === undefined) return this.key.seal(about, { error: 'つなぎ直してください' })
    if (!((h.n as number) > last)) return
    this.sessions.set(h.s as string, h.n as number)
    try {
      const { r, data } = await this.run(h, q.data)
      return await this.key.seal(about, { r: r ?? null }, data)
    } catch (e) { return this.key.seal(about, { error: (e as Error).message }) }
  }
  private async run(h: Json, data: Bytes): Promise<{ r?: unknown; data?: Uint8Array }> {
    const d = this.desk(), str = (k: string) => { if (typeof h[k] !== 'string') throw new Error('使えません'); return h[k] as string }
    const md = () => { const n = str('name'); if (!dates.kind(n)) throw new Error('名前が正しくありません'); return n }
    const m = () => { const x = str('m'); if (x !== 'toc' && x !== 'writing') throw new Error('使えません'); return x }
    switch (h.op) {
      case 'hashes': return { r: await d.hashes() }
      case 'attachments': return { r: await d.attachments() }
      case 'read': return { r: await d.read(md()) }
      case 'write': {
        const n = md(), t = str('text'), r = await d.write(n, t, h.was === null ? null : str('was'))
        if (r) this.taken.set(n, await hash(t))
        return { r }
      }
      case 'got': return { r: this.taken.get(md()) ?? null }
      case 'attachRead': { const x = await d.attachRead(str('name'), Number(h.from)); return { r: x.size, data: x.data } }
      case 'attachWrite': return { r: await d.attachWrite(str('name'), Number(h.from), data, h.last === true, typeof h.was === 'string' ? h.was : undefined) }
      case 'manual': return { r: await d.manual(m()) }
      case 'saveManual': return { r: await d.saveManual(m(), h.text === null ? null : str('text')) }
      case 'done': return { r: await this.on('done') }
      default: throw new Error('使えません')
    }
  }
}

// ---- QR ----
export interface Pair { key: string; port: number; at: string[]; name: string }
export const pairText = (p: Pair) => `almanote://pair?${new URLSearchParams({ k: p.key, p: String(p.port), a: p.at.join(','), n: p.name })}`
export function readPair(s: string): Pair | undefined {
  const m = /^almanote:\/\/pair\?(.*)$/.exec(s.trim())
  if (!m) return
  const q = new URLSearchParams(m[1]), key = q.get('k') ?? '', port = Number(q.get('p'))
  if (!/^[\w-]{43}$/.test(key) || !(port > 0 && port < 65536)) return
  return { key, port, at: (q.get('a') ?? '').split(',').filter((x) => /^[\d.]+$/.test(x)), name: q.get('n') ?? '' }
}
