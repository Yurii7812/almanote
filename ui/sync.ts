// スマホの側で、PC と合わせる時を決める。開いた時・書いた後・裏へ回る時と、開いている間は10秒ごと
import * as dates from '../core/dates.ts'
import type { Host } from '../core/host.ts'
import type { Store } from '../core/store.ts'
import { Sync } from '../core/sync.ts'
import { Client, Key, random, readPair, type Pair } from '../core/wire.ts'

/** 覚えておくこと。good = 前につながった住所 */
interface Saved extends Pair { good?: string; last?: string }
export type Trouble = 'far' | 'other'

export class PhoneSync {
  private pc?: Saved
  private error?: { why: Trouble; text: string }
  private timer?: ReturnType<typeof setTimeout>
  private running?: Promise<void>
  private more = false
  /** 状態が変わった時 */
  onChange: () => void = () => {}
  constructor(private host: Host, private store: Store) {}

  async load(): Promise<void> {
    const t = await this.host.keep!.read('pc')
    this.pc = t === null ? undefined : JSON.parse(t)
  }
  get status(): { name: string; last?: string; error?: { why: Trouble; text: string }; running: boolean } | undefined {
    return this.pc && { name: this.pc.name, last: this.pc.last, error: this.error, running: this.running !== undefined }
  }
  private save(): Promise<void> { return this.host.keep!.write('pc', this.pc ? JSON.stringify(this.pc) : null) }

  /** QR を読んだ */
  async join(text: string): Promise<boolean> {
    const p = readPair(text)
    if (!p) return false
    await this.running
    // 相手が変わる。前に合わせた中身の控えは使わない（index が無ければ、両方の中身を全部残す形で合わせる）
    for (const k of ['index', 'journal', 'sent', 'files']) await this.host.keep!.write(k, null)
    this.pc = p
    this.error = undefined
    await this.save()
    void this.now()
    return true
  }
  async leave(): Promise<void> {
    clearTimeout(this.timer)
    this.pc = undefined
    this.error = undefined
    await this.save()
    this.onChange()
  }

  soon(ms = 1200): void {
    if (!this.pc) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.now(), ms)
  }
  now(): Promise<void> {
    if (!this.pc) return Promise.resolve()
    if (this.running) { this.more = true; return this.running }
    clearTimeout(this.timer)
    this.running = this.once().finally(() => {
      this.running = undefined
      this.onChange()
      if (!this.pc) return
      const more = this.more
      this.more = false
      if (document.visibilityState === 'visible') this.soon(more ? 300 : this.error ? 20000 : 10000)
    })
    this.onChange()
    return this.running
  }
  private async once(): Promise<void> {
    const pc = this.pc!
    try {
      const c = await this.connect(pc)
      if (!c) { this.error = { why: 'far', text: '' }; return }
      await new Sync(this.store, this.host.side!, this.host.keep!).run(c)
      await c.done()
      pc.last = dates.now()
      this.error = undefined
      if (this.pc === pc) await this.save()
    } catch (e) {
      console.warn(e)
      this.error = { why: 'other', text: (e as Error).message }
    }
  }
  /** 届く住所を探す。前につながった所 → USB と、QR にあった所 → Wi-Fi の中を探す */
  private async connect(pc: Saved): Promise<Client | undefined> {
    const key = await Key.of(pc.key), me = await this.host.phone!()
    const go = async (at: string) => {
      const c = new Client(key, (b) => this.host.post!(`http://${at}:${pc.port}/`, b), me)
      pc.name = await c.hello()
      if (pc.good !== at) { pc.good = at; if (this.pc === pc) await this.save() }
      return c
    }
    const first = async (l: string[]) => { try { return await Promise.any(l.map(go)) } catch { return undefined } }
    const known = ['127.0.0.1', ...pc.at].filter((x) => x !== pc.good)
    const c = (pc.good && await first([pc.good])) || await first(known)
    if (c) return c
    const ask = new Uint8Array([...Uint8Array.from(key.id.match(/../g)!, (x) => parseInt(x, 16)), ...random(16)])
    const found = await this.host.find!(pc.port, ask).catch(() => [])
    return found.length ? first(found) : undefined
  }
}
