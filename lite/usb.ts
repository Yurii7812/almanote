// USB でつないだスマホの小さい版と、PC のノートを合わせる。同期の決まりは画面版と同じ（core/sync.ts）
// どちらで足したものも残す。消した操作は伝えない（片方で消しても、もう片方から戻る）
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import * as dates from '../core/dates.ts'
import { fromDisk, toDisk } from '../core/disk.ts'
import { Store } from '../core/store.ts'
import { hash, Sync, type Remote } from '../core/sync.ts'
import { Vault } from '../desktop/files.ts'
import * as ops from './ops.ts'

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

/** 片方で名前を変えた note の、もう片方に残った古い名前を片付ける（そのままだと戻ってくる）。
 * 前に合わせた時から変わっていなくて、行が全部、新しい名前のファイルにある時だけ */
async function dropRenamed(phone: string, pc: string, keep: { read(k: string): Promise<string | null>; write(k: string, t: string | null): Promise<void> }) {
  const index: Record<string, string> = JSON.parse(await keep.read('index') ?? '{}')
  let changed = false
  for (const n of Object.keys(index)) {
    if (dates.kind(n) !== 'note') continue
    const base = await keep.read(`base-${n}`)
    if (base === null) continue
    for (const [stale, moved] of [[phone, pc], [pc, phone]]) {
      const old = await new Disk(stale).read(n)
      if (old === null || await hash(old) !== index[n] || await new Disk(moved).read(n) !== null) continue
      for (const m of await new Disk(moved).list()) {
        if (dates.kind(m) !== 'note' || index[m] !== undefined) continue
        const have = new Set((await new Disk(moved).read(m))!.split('\n'))
        if (!ops.renamed(base.split('\n'), n, m, true).every((l) => !l.trim() || have.has(l))) continue
        rmSync(join(stale, `${n}.md`))
        delete index[n]
        changed = true
        await keep.write(`base-${n}`, null)
        break
      }
      if (index[n] === undefined) break
    }
  }
  if (changed) await keep.write('index', JSON.stringify(index))
}

/** スマホの中身を手元に写した phone と、PC の pc を合わせる。keep は前に合わせた中身（途中で失敗したら残さない） */
export async function merge(phone: string, pc: string, state: string): Promise<() => void> {
  const at = (k: string) => join(state, encodeURIComponent(k))
  const next = new Map<string, string | null>()
  const keep = {
    async read(k: string) { return next.has(k) ? next.get(k)! : existsSync(at(k)) ? readFileSync(at(k), 'utf8') : null },
    async write(k: string, t: string | null) { next.set(k, t) },
  }
  await dropRenamed(phone, pc, keep)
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

/** almanote-usb [status | install | backup]。何も付けなければ合わせる */
/** そのスマホと合わせたことがあれば、その目印の場所 */
const synced = (share: string, serial: string) => ['synced', 'index'].map((f) => join(share, serial, f)).find((f) => existsSync(f))

/** 手で合わせるのと自動で合わせるのが、重ならないように */
function lock(share: string): () => void {
  mkdirSync(share, { recursive: true })
  const at = join(share, 'lock')
  const busy = () => {
    try { process.kill(+readFileSync(at, 'utf8'), 0); return true } catch { return false }
  }
  if (existsSync(at) && busy()) throw new Error('いま合わせているところです。少し待ってください')
  writeFileSync(at, String(process.pid))
  return () => rmSync(at, { force: true })
}

/** USB につないだら合わせる。新しい APK を置いた時は入れる。
 * 前に一度合わせたスマホだけ（知らないスマホに、日記を全部コピーしない） */
async function watch(share: string, adbs: () => string[]) {
  const done = new Set<string>()
  for (;;) {
    let here: string[] = []
    try { here = existsSync(join(share, 'auto-off')) ? [] : adbs() } catch { /* adb が起き直している */ }
    const apk = join(share, 'almanote-lite.apk')
    const now = new Set(here.filter((d) => synced(share, d)).map((d) => `${d} ${existsSync(apk) ? statSync(apk).mtimeMs : 0}`))
    for (const k of done) if (!now.has(k)) done.delete(k)
    for (const k of now) {
      if (done.has(k)) continue
      let ok = true, message = ''
      try {
        message = execFileSync(process.execPath, [process.argv[1]], { encoding: 'utf8', env: { ...process.env, ANDROID_SERIAL: k.split(' ')[0] }, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
      } catch (e) {
        ok = false
        message = String((e as { stderr?: string }).stderr || (e as Error).message).trim()
      }
      console.log(message)
      try { execFileSync('notify-send', ['-a', 'almanote', ok ? 'スマホと合わせました' : 'スマホと合わせられません', message], { stdio: 'ignore' }) } catch { /* 知らせる道具が無い */ }
      // 失敗した時も、つなぎ直すまで繰り返さない
      done.add(k)
    }
    await new Promise((r) => setTimeout(r, 3000))
  }
}

async function main(cmd = 'sync') {
  const share = join(process.env.XDG_DATA_HOME || join(HOME, '.local', 'share'), 'almanote-usb')
  if (cmd === 'backup') {
    mkdirSync(join(share, 'backup'), { recursive: true })
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [join(share, 'backup')], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
    return console.log(`控え: ${join(share, 'backup')}`)
  }
  // 自動のオン・オフ。印があれば、つないでも何もしない
  const off = join(share, 'auto-off')
  const auto = () => `自動で合わせる: ${existsSync(off) ? 'オフ' : 'オン'}`
  if (cmd === 'auto') {
    mkdirSync(share, { recursive: true })
    if (existsSync(off)) rmSync(off)
    else writeFileSync(off, '')
    return console.log(auto())
  }
  const bin = join(HOME, 'Android', 'Sdk', 'platform-tools', 'adb')
  const ADB = existsSync(bin) ? bin : 'adb'
  const run = (...a: string[]) => execFileSync(ADB, a, { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 600_000, stdio: ['ignore', 'pipe', 'pipe'] })
  const devices = () => run('devices').split('\n').slice(1).map((l) => l.split('\t')).filter((x) => x[1])
  if (cmd === 'watch') return watch(share, () => devices().filter((x) => x[1].trim() === 'device').map((x) => x[0]))
  if (cmd === 'status') console.log(auto())
  const all = devices()
  const found = all.filter((x) => x[1].trim() === 'device')
  if (!found.length) {
    throw new Error(all.length ? 'スマホの画面で、USB デバッグを「許可」してください' : 'スマホが見つかりません。USB でつないで、USB デバッグを許可してください')
  }
  const serial = process.env.ANDROID_SERIAL || found[0][0]
  const adb = (...a: string[]) => run('-s', serial, ...a)
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  const apk = join(share, 'almanote-lite.apk')
  const have = adb('shell', `pm list packages ${PKG}`).split('\n').includes(`package:${PKG}`)
  const on = have && existsSync(apk) ? adb('shell', `sha256sum $(pm path ${PKG} | cut -d: -f2)`).slice(0, 64) : ''
  const old = existsSync(apk) && on !== createHash('sha256').update(readFileSync(apk)).digest('hex')
  if (cmd === 'status') {
    console.log(`スマホ: つながっています（${adb('shell', 'getprop ro.product.model').trim()}）`)
    console.log(`アプリ: ${!have ? '入っていません' : old ? '新しい版があります' : '入っています'}`)
    const at = synced(share, serial)
    console.log(`最後に合わせた: ${at ? statSync(at).mtime.toLocaleString('ja-JP') : 'まだありません'}`)
    return
  }
  const unlock = lock(share)
  process.on('exit', unlock)
  // 入っていなければ入れる。新しい版を置いていれば入れ直す（中のノートは残る）
  if (old) {
    console.log('スマホに almanote lite を入れています…')
    adb('install', '-r', apk)
    console.log('入れました')
  } else if (!have) throw new Error('入れる APK がありません（sh lite/install.sh）')
  if (cmd === 'install') {
    if (!old) console.log('もう新しい版が入っています')
    return
  }
  // ノートのフォルダは、アプリに作らせる。USB 側が先に作ると、アプリから読み書きできなくなる
  const owner = () => adb('shell', `stat -c %U ${q(`${FAR}/attachments`)} 2>/dev/null || true`).trim()
  if (owner() === 'shell') adb('shell', `mv ${q(FAR)} ${q(`${FAR}-old-${Date.now()}`)}`)
  if (!owner()) {
    adb('shell', `am force-stop ${PKG}; am start -n ${PKG}/.Main`)
    for (let i = 0; !owner(); i++) {
      if (i > 30) throw new Error('スマホで almanote lite を一度開いてから、もう一度実行してください')
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
  /** スマホの中のハッシュ */
  const far = () => new Map(adb('shell', `cd ${q(FAR)} && find . -type f ! -name '.*' -exec sha256sum {} +`).split('\n').filter(Boolean)
    .map((l) => [l.slice(66).replace(/^\.\//, ''), l.slice(0, 64)]))

  const pc = vaultDir()
  mkdirSync(pc, { recursive: true })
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
      const after = sums(phone)
      const changed = [...after].filter(([f, h]) => before.get(f) !== h)
      const removed = [...before.keys()].filter((f) => !after.has(f) && f.endsWith('.md'))
      // 合わせている間にスマホで書かれた物は、上書きしない。はじめからやり直す
      const now = far()
      if ([...changed.map(([f]) => f), ...removed].some((f) => now.get(f) !== before.get(f))) continue
      for (const f of removed) adb('shell', `rm ${q(`${FAR}/${f}`)}`)
      for (const [f] of changed) {
        const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : ''
        const part = `${FAR}/${dir}.push`
        adb('push', join(phone, f), part)
        adb('shell', `mv ${q(part)} ${q(`${FAR}/${f}`)}`)
      }
      done()
      mkdirSync(join(share, serial), { recursive: true })
      writeFileSync(join(share, serial, 'synced'), '')
      console.log(`合わせました（スマホへ ${changed.length + removed.length} 件）`)
      return
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }
  throw new Error('合わせている間にスマホで書かれ続けました。書くのを止めて、もう一度実行してください')
}

if (process.argv[1]?.endsWith('almanote-usb.mjs')) main(process.argv[2]).catch((e) => { console.error(e.message); process.exit(1) })
