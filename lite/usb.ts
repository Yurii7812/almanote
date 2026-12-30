// USB でつないだスマホの小さい版と、PC のノートを合わせる。同期の決まりは画面版と同じ（core/sync.ts）
// どちらで足したものも残す。消した操作は伝えない（片方で消しても、もう片方から戻る）
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import * as dates from '../core/dates.ts'
import { fromDisk, toDisk } from '../core/disk.ts'
import { Store } from '../core/store.ts'
import { hash, Sync, type Remote } from '../core/sync.ts'
import { Vault } from '../desktop/files.ts'

const PKG = 'net.yurii.almanotelite'
const FAR = `/sdcard/Android/data/${PKG}/files/vault`
const HOME = homedir()

/** ファイルの上は Neovim の目次の形、合わせる時は中の形 */
export class Disk extends Vault {
  async read(name: string) { const t = await super.read(name); return t === null ? null : fromDisk(t) }
  async write(name: string, text: string, was: string | null) {
    const now = await super.read(name)
    if ((now === null ? null : fromDisk(now)) !== was) return false
    return super.write(name, toDisk(text), now)
  }
  async hashes() {
    const out: Record<string, string> = {}
    for (const n of await this.list()) if (dates.kind(n)) out[n] = await hash((await this.read(n))!)
    return out
  }
  async manual() { return null }
  async saveManual() {}
}
/** 合わせる相手（PC）として。こちらの write は、前の中身をハッシュで比べる */
function remote(v: Disk): Remote {
  return {
    hashes: () => v.hashes(),
    read: (n) => v.read(n),
    async write(n, text, was) {
      const now = await v.read(n)
      if ((now === null ? null : await hash(now)) !== was) return false
      return v.write(n, text, now)
    },
    async got(n) { return (await v.hashes())[n] ?? null },
    attachments: () => v.attachments(),
    attachRead: (n, from) => v.attachRead(n, from),
    attachWrite: (n, from, d, last, was) => v.attachWrite(n, from, d, last, was),
    manual: () => v.manual(),
    saveManual: () => v.saveManual(),
  }
}

/** スマホの中身を手元に写した phone と、PC の pc を合わせる。keep は前に合わせた中身（途中で失敗したら残さない） */
export async function merge(phone: string, pc: string, state: string): Promise<() => void> {
  const at = (k: string) => join(state, encodeURIComponent(k))
  const next = new Map<string, string | null>()
  const keep = {
    async read(k: string) { return next.has(k) ? next.get(k)! : existsSync(at(k)) ? readFileSync(at(k), 'utf8') : null },
    async write(k: string, t: string | null) { next.set(k, t) },
  }
  const local = new Disk(phone)
  await new Sync(new Store(local), local, keep).run(remote(new Disk(pc)))
  return () => {
    mkdirSync(state, { recursive: true })
    for (const [k, t] of next) if (t === null) rmSync(at(k), { force: true }); else writeFileSync(at(k), t)
  }
}

/** 中の全部のファイル（隠しファイルは除く）→ ハッシュ */
export function sums(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.name.startsWith('.')) continue
      if (e.isDirectory()) walk(p); else out.set(relative(dir, p), createHash('sha256').update(readFileSync(p)).digest('hex'))
    }
  }
  walk(dir)
  return out
}

function vaultDir(): string {
  if (process.env.ALMANOTE_DIR) return process.env.ALMANOTE_DIR
  try {
    const t = readFileSync(join(process.env.XDG_CONFIG_HOME || join(HOME, '.config'), 'almanote', 'vault'), 'utf8').trim()
    if (t) return t.replace(/^~/, HOME)
  } catch { /* 決めていなければ ~/almanote */ }
  return join(HOME, 'almanote')
}

async function main() {
  const bin = join(HOME, 'Android', 'Sdk', 'platform-tools', 'adb')
  const ADB = existsSync(bin) ? bin : 'adb'
  const run = (...a: string[]) => execFileSync(ADB, a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] })
  const found = run('devices').split('\n').slice(1).map((l) => l.split('\t')).filter((x) => x[1]?.trim() === 'device')
  if (!found.length) throw new Error('スマホが見つかりません。USB でつないで、USB デバッグを許可してください')
  const serial = process.env.ANDROID_SERIAL || found[0][0]
  const adb = (...a: string[]) => run('-s', serial, ...a)
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  // 入っていなければ入れる。新しい版を置いていれば入れ直す（中のノートは残る）
  const apk = join(HOME, '.local', 'share', 'almanote-usb', 'almanote-lite.apk')
  const have = adb('shell', `pm list packages ${PKG}`).includes(PKG)
  if (existsSync(apk)) {
    const on = have ? adb('shell', `sha256sum $(pm path ${PKG} | cut -d: -f2)`).slice(0, 64) : ''
    if (on !== createHash('sha256').update(readFileSync(apk)).digest('hex')) {
      console.log('スマホに almanote lite を入れます…')
      adb('install', '-r', apk)
    }
  } else if (!have) throw new Error('スマホに almanote lite が入っていません')
  if (!have) adb('shell', `am start -n ${PKG}/.Main`)
  adb('shell', `mkdir -p ${q(`${FAR}/attachments`)}`)
  /** スマホの中のハッシュ */
  const far = () => new Map(adb('shell', `cd ${q(FAR)} && find . -type f ! -name '.*' -exec sha256sum {} +`).split('\n').filter(Boolean)
    .map((l) => [l.slice(66).replace(/^\.\//, ''), l.slice(0, 64)]))

  const pc = vaultDir()
  mkdirSync(pc, { recursive: true })
  const share = join(process.env.XDG_DATA_HOME || join(HOME, '.local', 'share'), 'almanote-usb')
  // 合わせる前の PC の控え（文章）
  const backup = join(share, 'backup', new Date().toISOString().replace(/[:.]/g, '-'))
  cpSync(pc, backup, { recursive: true, filter: (p) => !p.startsWith(join(pc, 'attachments')) && !p.startsWith(join(pc, '.')) })

  for (let i = 0; i < 3; i++) {
    const tmp = mkdtempSync(join(tmpdir(), 'almanote-usb-'))
    try {
      const phone = join(tmp, 'vault')
      adb('pull', FAR, phone)
      mkdirSync(phone, { recursive: true })
      const before = sums(phone)
      const done = await merge(phone, pc, join(share, serial))
      const changed = [...sums(phone)].filter(([f, h]) => before.get(f) !== h)
      // 合わせている間にスマホで書かれた物は、上書きしない。はじめからやり直す
      const now = far()
      if (changed.some(([f]) => now.get(f) !== before.get(f))) continue
      for (const [f] of changed) {
        const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : ''
        const part = `${FAR}/${dir}.push`
        adb('push', join(phone, f), part)
        adb('shell', `mv ${q(part)} ${q(`${FAR}/${f}`)}`)
      }
      done()
      console.log(`合わせました（スマホへ ${changed.length} 件）。PC の控え: ${backup}`)
      return
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }
  throw new Error('合わせている間にスマホで書かれ続けました。書くのを止めて、もう一度実行してください')
}

if (process.argv[1]?.endsWith('almanote-usb.mjs')) main().catch((e) => { console.error(e.message); process.exit(1) })
