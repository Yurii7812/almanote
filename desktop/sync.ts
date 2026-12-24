// スマホと合わせる受け口。画面版からも、窓なし（Vim・Neovim から）でも、同じものが動く。
// 同時に動いても、口を開けるのは1つだけ。その1つが終わると、残りが代わる
import { execFile } from 'node:child_process'
import { createSocket, type Socket } from 'node:dgram'
import { existsSync } from 'node:fs'
import { createServer, type Server as Http } from 'node:http'
import { homedir, hostname, networkInterfaces } from 'node:os'
import { delimiter, join } from 'node:path'
import * as dates from '../core/dates.ts'
import type { Paired } from '../core/host.ts'
import { hash } from '../core/sync.ts'
import { Key, pairText, random, Server, tagOf, toB64, type Desk } from '../core/wire.ts'
import type { Config } from './config.ts'
import { readText, writeText, type Vault } from './files.ts'

interface Phone { key: string; name: string; last?: string }
/** waiting = QR を出している間だけの鍵。until を過ぎたら使えない */
interface Saved { port?: number; usb?: boolean; phones: Phone[]; waiting?: { key: string; until: number } }
const MAX = 8 * 1024 * 1024

export class SyncServer {
  private http?: Http
  private udp?: Socket
  private timer?: NodeJS.Timeout
  private servers = new Map<string, Server>()
  private busy = Promise.resolve()
  private closed = false
  constructor(private config: Config, private vault: () => Vault) {}

  private get file() { return join(this.config.dir, 'sync.json') }
  private async load(): Promise<Saved> {
    const t = await readText(this.file)
    try { return t === null ? { phones: [] } : JSON.parse(t) as Saved } catch { return { phones: [] } }
  }
  /** 読んで直して書く。画面版と窓なしが同時に動いても、読んだ時から変わっていたらやり直す */
  private edit(f: (s: Saved) => void): Promise<void> {
    const run = async () => {
      for (;;) {
        const t = await readText(this.file), s: Saved = t === null ? { phones: [] } : JSON.parse(t)
        f(s)
        if (await writeText(this.file, JSON.stringify(s, null, 2) + '\n', async () => await readText(this.file) === t, 0o600)) return
      }
    }
    const p = this.busy.then(run, run)
    this.busy = p.catch(() => {})
    return p
  }

  /** 合わせるスマホがある時だけ、口を開ける。false = まだ1台も無い */
  async start(): Promise<boolean> {
    const s = await this.load()
    if (!s.phones.length && !(s.waiting && s.waiting.until > Date.now())) return false
    if (!this.timer && !this.closed) this.timer = setInterval(() => void this.tick(), 5000)
    await this.tick()
    return true
  }
  close(): void { this.closed = true; clearInterval(this.timer); this.shut() }
  private shut(): void { this.http?.close(); this.http?.closeAllConnections(); this.http = undefined; this.udp?.close(); this.udp = undefined }

  private async tick(): Promise<void> {
    const s = await this.load()
    const need = s.phones.length > 0 || (s.waiting !== undefined && s.waiting.until > Date.now())
    if (!need) { this.shut(); return }
    if (!this.http) await this.listen(s.port!)
    if (this.http && s.usb) await reverse(s.port!)
  }
  private async listen(port: number): Promise<void> {
    if (this.closed) return
    const http = createServer((q, r) => {
      const parts: Buffer[] = []
      let size = 0
      q.on('data', (d: Buffer) => { size += d.length; if (size > MAX) q.destroy(); else parts.push(d) })
      q.on('end', () => void this.answer(Buffer.concat(parts)).then((a) => { if (a) r.end(a); else q.socket.destroy() }, () => q.socket.destroy()))
      q.on('error', () => {})
    })
    const ok = await new Promise<boolean>((f) => { http.once('error', () => f(false)); http.listen(port, '0.0.0.0', () => f(true)) })
    if (!ok) return // ほかの almanote が開けている。終わったら代わる
    if (this.closed || this.http) { http.close(); return }
    this.http = http
    // PC の住所が変わった時、スマホが探せるように。知っている鍵の名札にだけ、同じものを返す
    const udp = createSocket('udp4')
    udp.on('error', () => { udp.close(); if (this.udp === udp) this.udp = undefined })
    udp.on('message', (m, from) => { if (m.length === 24) void this.server(tagOf(m)).then((x) => { if (x) udp.send(m, from.port, from.address) }) })
    udp.bind(port)
    this.udp = udp
  }

  private async server(id: string): Promise<Server | undefined> {
    const s = await this.load()
    const keys = [...s.phones.map((p) => p.key), ...(s.waiting && s.waiting.until > Date.now() ? [s.waiting.key] : [])]
    for (const k of keys) {
      const key = await Key.of(k)
      if (key.id !== id) continue
      if (!this.servers.has(k)) this.servers.set(k, new Server(key, () => this.desk(), hostname(), (what, phone) => this.edit((x) => {
        let p = x.phones.find((y) => y.key === k)
        if (what === 'hello' && !p && x.waiting?.key === k) { p = { key: k, name: '' }; x.phones.push(p); delete x.waiting }
        if (!p) return
        if (what === 'hello') p.name = phone ?? ''
        else p.last = dates.now()
      })))
      return this.servers.get(k)
    }
  }
  private async answer(b: Uint8Array): Promise<Uint8Array | undefined> {
    return b.length < 36 ? undefined : (await this.server(tagOf(b)))?.answer(b)
  }
  private desk(): Desk {
    const v = this.vault(), c = this.config
    return {
      hashes: () => v.hashes(), read: (n) => v.read(n), attachments: () => v.attachments(),
      attachRead: (n, f) => v.attachRead(n, f), attachWrite: (n, f, d, l) => v.attachWrite(n, f, d, l),
      manual: (m) => c.manual(m), saveManual: (m, t) => c.saveManual(m, t),
      write: async (n, t, was) => {
        const now = await v.read(n)
        if ((now === null ? null : await hash(now)) !== was) return false
        return v.write(n, t, now)
      },
    }
  }

  // ---- 設定の画面から ----
  /** QR に入れる文字。10分だけ使える */
  async invite(): Promise<string> {
    const key = toB64(random(32)), free = await freePort()
    await this.edit((s) => { s.port ??= free; s.waiting = { key, until: Date.now() + 10 * 60000 } })
    await this.start()
    return pairText({ key, port: (await this.load()).port!, at: addresses(), name: hostname() })
  }
  /** QR の画面を閉じた */
  async uninvite(): Promise<void> { if ((await this.load()).waiting) await this.edit((s) => { delete s.waiting }) }
  async paired(): Promise<Paired> {
    const s = await this.load()
    return { usb: !!s.usb, phones: await Promise.all(s.phones.map(async (p) => ({ id: (await Key.of(p.key)).id, name: p.name, last: p.last }))) }
  }
  async forget(id: string): Promise<void> {
    const gone = await Promise.all((await this.load()).phones.map(async (p) => [(await Key.of(p.key)).id, p.key]))
    const key = gone.find(([i]) => i === id)?.[1]
    await this.edit((s) => { s.phones = s.phones.filter((p) => p.key !== key) })
    if (key) this.servers.delete(key)
  }
  /** USB でも合わせる。adb が無ければ 'none'、つながったスマホが無ければ 'empty' */
  async usb(on: boolean): Promise<'ok' | 'none' | 'empty'> {
    if (on && !adb()) return 'none'
    await this.edit((s) => { s.usb = on })
    return !on || await reverse((await this.load()).port!) ? 'ok' : 'empty'
  }
}

const freePort = () => new Promise<number>((ok, no) => {
  const s = createServer()
  s.once('error', no)
  s.listen(0, () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)) })
})
const addresses = () => Object.entries(networkInterfaces()).filter(([n]) => !/^(docker|br-|veth|virbr|vmnet|vEthernet)/.test(n))
  .flatMap(([, l]) => l ?? []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address).slice(0, 6)

// ---- USB（adb reverse） ----
function adb(): string | undefined {
  if (process.env.ALMANOTE_ADB) return process.env.ALMANOTE_ADB
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb', h = homedir()
  return [...(process.env.PATH ?? '').split(delimiter), join(process.env.ANDROID_HOME ?? '/', 'platform-tools'), join(h, 'Android/Sdk/platform-tools'), join(h, 'Library/Android/sdk/platform-tools'),
    join(process.env.LOCALAPPDATA ?? '/', 'Android/Sdk/platform-tools'), '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).map((d) => join(d, exe)).find((p) => existsSync(p))
}
const run = (a: string[]) => new Promise<string>((f) => { const x = adb(); if (!x) f(''); else execFile(x, a, { timeout: 8000, windowsHide: true }, (e, out) => f(e ? '' : out || 'ok')) })
/** USB のスマホから、この PC の口に届くようにする */
async function reverse(port: number): Promise<boolean> {
  const l = (await run(['devices'])).split('\n').map((x) => /^(\S+)\tdevice$/.exec(x.trim())?.[1]).filter((x) => x !== undefined)
    .filter((x) => !process.env.ALMANOTE_SERIAL || x === process.env.ALMANOTE_SERIAL)
  let any = false
  for (const s of l) if (await run(['-s', s, 'reverse', `tcp:${port}`, `tcp:${port}`])) any = true
  return any
}
