// スマホの側の Host。頼みは Native.call に渡し、答えは host.done で返ってくる
import type { Host } from '../core/host.ts'
import { load } from '../core/punct-load.ts'
import type { Punctuator } from '../core/punct.ts'
import type { Side } from '../core/sync.ts'
declare const Native: { call(id: number, name: string, args: string): void; dark(): boolean }

const wait = new Map<number, [(v: unknown) => void, (e: Error) => void]>()
let count = 0
const call = (name: string, ...a: unknown[]) => new Promise<unknown>((ok, no) => {
  const id = ++count
  wait.set(id, [ok, no])
  Native.call(id, name, JSON.stringify(a.map((x) => x ?? null)))
})
const on: Record<string, (() => void)[]> = { change: [], dark: [], asked: [] }
const NAMES = ['list', 'read', 'write', 'settings', 'saveSettings', 'state', 'saveState', 'openAttachment', 'openUrl', 'copy', 'paste',
  'manual', 'saveManual', 'place', 'choosePlace', 'openBackup', 'bars', 'version', 'newVersion', 'update', 'phone', 'asked'] as const
const base64 = (d: Uint8Array) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok((r.result as string).split(',')[1] ?? '')
  r.onerror = () => no(r.error)
  r.readAsDataURL(new Blob([d as Uint8Array<ArrayBuffer>]))
})
const PART = 768 * 1024
const bytes = (s: unknown) => Uint8Array.from(atob(s as string), (c) => c.charCodeAt(0))
const ask = <T>(name: string, ...a: unknown[]) => call(name, ...a) as Promise<T>
// 句読点を足す。モデルは最初に使う時に読む
let model: Promise<Punctuator> | undefined
const get = async (f: string) => { const r = await fetch(`/punct/${f}`); if (!r.ok) throw new Error(`${f} がありません`); return new Uint8Array(await r.arrayBuffer()) }
async function punct(text: string, breaks?: boolean): Promise<string> {
  model ??= Promise.all([get('model.onnx'), get('vocab.tsv'), get('ort.wasm')]).then(([m, v, w]) => load(m, new TextDecoder().decode(v), w))
  model.catch(() => { model = undefined })
  return (await model).add(text, breaks)
}

const host = {
  punct,
  platform: 'android',
  ...Object.fromEntries(NAMES.map((n) => [n, (...a: unknown[]) => call(n, ...a)])),
  async attach(name: string, data: Uint8Array) {
    const n = Date.now() % 1e9 + ++count
    for (let i = 0; i < data.length; i += PART) await call('part', n, await base64(data.subarray(i, i + PART)))
    return call('attach', name, n)
  },
  side: {
    hashes: () => ask('hashes'),
    read: (n) => ask('read', n),
    attachments: () => ask('attachments'),
    attachRead: async (n, from) => { const r = await ask<{ data: string; size: number }>('attachRead', n, from); return { data: bytes(r.data), size: r.size } },
    attachWrite: async (n, from, d, last, was) => ask('attachWrite', n, from, await base64(d), last, was),
    manual: (m) => ask('manual', m),
    saveManual: (m, t) => ask('saveManual', m, t),
  } satisfies Side,
  keep: { read: (k: string) => ask<string | null>('keepRead', k), write: (k: string, t: string | null) => ask<void>('keepWrite', k, t) },
  post: async (url: string, b: Uint8Array) => bytes(await call('post', url, await base64(b))),
  find: async (port: number, b: Uint8Array) => ask<string[]>('find', port, await base64(b)),
  attachUrl: (f: string) => `/attachments/${encodeURIComponent(f)}`,
  attachment: async (f: string) => { const r = await fetch(`/attachments/${encodeURIComponent(f)}`, { cache: 'no-store' }); if (!r.ok) throw new Error(`${r.status}`); return new Uint8Array(await r.arrayBuffer()) },
  async replace(f: string, d: Uint8Array, was: string) {
    let ok = false
    for (let i = 0; i < d.length; i += PART) ok = await ask<boolean>('attachWrite', f, i, await base64(d.subarray(i, i + PART)), i + PART >= d.length, was)
    return ok
  },
  onChange: (f: () => void) => { on.change.push(f) },
  dark: () => Native.dark(),
  onDark: (f: () => void) => { on.dark.push(f) },
  onAsked: (f: () => void) => { on.asked.push(f) },
  // Kotlin から呼ばれる
  fire: (k: string) => on[k].forEach((f) => f()),
  done: (id: number, v: unknown, error?: string) => {
    const w = wait.get(id)
    wait.delete(id)
    if (error) w?.[1](new Error(error)); else w?.[0](v)
  },
  /** 端末の「戻る」。戻る所が無ければ false で、アプリを裏へ */
  back: (): boolean => {
    const top = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (top) { top.close(); return true }
    if (window.app?.canBack) { void window.app.back(); return true }
    if (window.app?.here && window.app.here.v !== 'day') { void window.app.today(); return true }
    return false
  },
}
window.host = host as unknown as Host
