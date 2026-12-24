// スマホの側の Host。頼みは Native.call に渡し、答えは host.done で返ってくる
import type { Host } from '../core/host.ts'
declare const Native: { call(id: number, name: string, args: string): void; dark(): boolean }

const wait = new Map<number, [(v: unknown) => void, (e: Error) => void]>()
let count = 0
const call = (name: string, ...a: unknown[]) => new Promise<unknown>((ok, no) => {
  const id = ++count
  wait.set(id, [ok, no])
  Native.call(id, name, JSON.stringify(a.map((x) => x ?? null)))
})
const on: Record<string, (() => void)[]> = { change: [], dark: [] }
const NAMES = ['list', 'read', 'write', 'settings', 'saveSettings', 'state', 'saveState', 'openAttachment', 'openUrl', 'copy', 'paste',
  'manual', 'saveManual', 'place', 'choosePlace', 'openBackup', 'bars'] as const
const base64 = (d: Uint8Array) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok((r.result as string).split(',')[1] ?? '')
  r.onerror = () => no(r.error)
  r.readAsDataURL(new Blob([d as Uint8Array<ArrayBuffer>]))
})
const PART = 768 * 1024
const host = {
  platform: 'android',
  ...Object.fromEntries(NAMES.map((n) => [n, (...a: unknown[]) => call(n, ...a)])),
  async attach(name: string, data: Uint8Array) {
    const n = Date.now() % 1e9 + ++count
    for (let i = 0; i < data.length; i += PART) await call('part', n, await base64(data.subarray(i, i + PART)))
    return call('attach', name, n)
  },
  attachUrl: (f: string) => `/attachments/${encodeURIComponent(f)}`,
  onChange: (f: () => void) => { on.change.push(f) },
  dark: () => Native.dark(),
  onDark: (f: () => void) => { on.dark.push(f) },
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
