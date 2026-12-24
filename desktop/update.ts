// 新しい版。確かめるのは押した時だけ。入れるのは install-app.sh / .ps1 に任せる
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const REPO = 'Yurii7812/almanote'
const BASE = process.env.ALMANOTE_APP_URL ?? `https://github.com/${REPO}/releases/latest/download`
const RAW = process.env.ALMANOTE_APP_URL ?? `https://raw.githubusercontent.com/${REPO}/main`

export const newer = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}
async function get(url: string): Promise<string> {
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`${r.status}`)
  return r.text()
}
/** 今より新しい版があれば、その番号 */
export async function check(now: string): Promise<string | null> {
  const v = (await get(`${BASE}/VERSION`)).trim()
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error('VERSION')
  return newer(v, now) ? v : null
}
/** スマホのアプリ。now より新しければ落として、中身を確かめてから渡す */
export async function apk(now?: string): Promise<{ file: string; dir: string } | null> {
  if (!await check(now ?? '0.0.0')) return null
  const want = (await get(`${BASE}/SHA256SUMS`)).split('\n').find((x) => x.endsWith('  almanote.apk'))?.split(' ')[0]
  const r = await fetch(`${BASE}/almanote.apk`, { cache: 'no-store', signal: AbortSignal.timeout(300_000) })
  if (!r.ok) throw new Error(`${r.status}`)
  const b = Buffer.from(await r.arrayBuffer())
  if (createHash('sha256').update(b).digest('hex') !== want) throw new Error('sha256')
  const dir = await mkdtemp(join(tmpdir(), 'almanote-')), file = join(dir, 'almanote.apk')
  await writeFile(file, b)
  return { file, dir }
}
/** 落として確かめる所まで済んだら返る。その後アプリを閉じると、入れ替えて開き直す */
export async function install(): Promise<void> {
  const win = process.platform === 'win32'
  const script = await get(`${RAW}/${win ? 'install-app.ps1' : 'install-app.sh'}`)
  // ファイルに置いてから動かす。Windows の PowerShell は、BOM が無いと日本語が化ける
  const cwd = await mkdtemp(join(tmpdir(), 'almanote-'))
  const file = win ? 'install.ps1' : 'install.sh'
  await writeFile(join(cwd, file), win ? '\ufeff' + script : script)
  // Windows：PowerShell は detached だと何もせずに終わり、直に動かすとアプリと一緒に止められる。cmd を挟むと残る
  const [cmd, args] = win ? ['cmd.exe', ['/d', '/c', 'powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file]] : ['sh', [file]]
  const p = spawn(cmd as string, args as string[], { cwd, detached: !win, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ALMANOTE_WAIT: String(process.pid) } })
  let err = ''
  p.stderr.on('data', (d) => { err += d })
  const ready = new Promise<void>((ok, no) => {
    p.stdout.on('data', (d) => { if (/^ready/m.test(String(d))) ok() })
    p.on('error', no)
    p.on('exit', (c) => no(new Error(err.trim().split('\n').at(-1) || `${c}`)))
  })
  await ready
  p.unref()
}
