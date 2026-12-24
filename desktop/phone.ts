// USB でつないだスマホ（adb）。アプリを入れる・新しくする・この PC と合わせる
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { UsbPhone } from '../core/host.ts'

const PKG = 'net.yurii.almanote'
export function adb(): string | undefined {
  if (process.env.ALMANOTE_ADB) return process.env.ALMANOTE_ADB
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb', h = homedir()
  return [...(process.env.PATH ?? '').split(delimiter), join(process.env.ANDROID_HOME ?? '/', 'platform-tools'), join(h, 'Android/Sdk/platform-tools'), join(h, 'Library/Android/sdk/platform-tools'),
    join(process.env.LOCALAPPDATA ?? '/', 'Android/Sdk/platform-tools'), '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).map((d) => join(d, exe)).find((p) => existsSync(p))
}
const run = (a: string[], timeout = 8000) => new Promise<{ ok: boolean; out: string }>((f) => {
  const x = adb()
  if (!x) f({ ok: false, out: '' })
  else execFile(x, a, { timeout, windowsHide: true }, (e, out, err) => f({ ok: !e, out: `${out}${err}` }))
})
const list = async (): Promise<[serial: string, state: string][]> => (await run(['devices'])).out.split('\n').map((x) => /^(\S+)\t(device|unauthorized)\s*$/.exec(x))
  .filter((m) => m !== null).map((m): [string, string] => [m[1], m[2]]).filter(([s]) => !process.env.ALMANOTE_SERIAL || s === process.env.ALMANOTE_SERIAL)

/** USB のスマホから、この PC の口に届くようにする */
export async function reverse(port: number): Promise<boolean> {
  let any = false
  for (const [s, state] of await list()) if (state === 'device' && (await run(['-s', s, 'reverse', `tcp:${port}`, `tcp:${port}`])).ok) any = true
  return any
}
/** 今つながっているスマホ。adb が無ければ null */
export async function phones(): Promise<UsbPhone[] | null> {
  if (!adb()) return null
  return Promise.all((await list()).map(async ([serial, state]): Promise<UsbPhone> => {
    if (state !== 'device') return { serial, name: '', allowed: false }
    const [name, pkg] = await Promise.all([run(['-s', serial, 'shell', 'getprop', 'ro.product.model']), run(['-s', serial, 'shell', 'dumpsys', 'package', PKG])])
    return { serial, name: name.out.trim(), allowed: true, version: /^\s*versionName=(\S+)/m.exec(pkg.out)?.[1] }
  }))
}
/** 入れる。前のものがあれば上から。書いたものや設定は残る。違う鍵のものが入っていたら、消さずに 'key' */
export async function install(serial: string, apk: string): Promise<'ok' | 'key'> {
  const r = await run(['-s', serial, 'install', '-r', apk], 300_000)
  if (r.ok && /^Success/m.test(r.out)) return 'ok'
  if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE/.test(r.out)) return 'key'
  throw new Error(/INSTALL_\w+/.exec(r.out)?.[0] ?? (r.out.trim().split('\n').at(-1) || 'adb'))
}
/** スマホの almanote を開く。pair があれば、合わせるかをスマホで聞く */
export async function open(serial: string, pair?: string): Promise<void> {
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  const r = await run(['-s', serial, 'shell', `am start -n ${PKG}/.MainActivity${pair ? ` --es pair ${q(pair)}` : ''}`])
  if (!r.ok || /^Error/m.test(r.out)) throw new Error(r.out.trim().split('\n').at(-1))
}
