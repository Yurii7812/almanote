// 置き場所（vault）のファイル。Electron を使わないので、試験や MCP からもそのまま使える
import { constants, promises as fs, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { Files } from '../core/host.ts'

const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
export async function readText(p: string): Promise<string | null> {
  try { return await fs.readFile(p, 'utf8') } catch (e) { if (missing(e)) return null; throw e }
}
let count = 0
/** 別の名前に全部書いてから置き換える。check は置き換えるすぐ前に見る */
export async function writeText(p: string, text: string | Uint8Array, check: () => Promise<boolean> = async () => true, mode?: number): Promise<boolean> {
  await fs.mkdir(dirname(p), { recursive: true })
  let real = p
  try { real = await fs.realpath(p) } catch (e) { if (!missing(e)) throw e }
  const old = await fs.stat(real).then((s) => s.mode & 0o7777, () => undefined)
  const tmp = `${real}.tmp${process.pid}-${++count}`
  try {
    const f = await fs.open(tmp, 'w', mode ?? old ?? 0o644)
    try { await f.writeFile(text); await f.sync() } finally { await f.close() }
    if (old !== undefined) await fs.chmod(tmp, old)
    if (!await check()) return false
    for (let i = 0; ; i++) {
      try { await fs.rename(tmp, real); return true } catch (e) {
        // Windows では、ほかのアプリが読んでいる間だけ断られる
        if (i >= 10 || !['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
        await new Promise((r) => setTimeout(r, 30))
      }
    }
  } finally { await fs.rm(tmp, { force: true }) }
}

/** 添付に使える名前（FORMAT の決まり） */
export function safeName(name: string): string {
  return basename(name.replace(/\\/g, '/')).replace(/[\s()[\]<>#?%"'\\]/g, '_').replace(/^\.+/, '') || 'file'
}

export class Vault implements Files {
  readonly dir: string
  private watcher?: FSWatcher
  constructor(dir: string) { this.dir = resolve(dir) }
  private path(name: string): string {
    if (!/^[^/\\:]+$/.test(name) || name.startsWith('.')) throw new Error('名前が正しくありません')
    return join(this.dir, `${name}.md`)
  }
  async list(): Promise<string[]> {
    try { return (await fs.readdir(this.dir)).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)) } catch (e) { if (missing(e)) return []; throw e }
  }
  read(name: string): Promise<string | null> { return readText(this.path(name)) }
  write(name: string, text: string, was: string | null): Promise<boolean> {
    const p = this.path(name)
    return writeText(p, text, async () => (await readText(p)) === was)
  }
  /** 添付に置く。同じ名前があれば -2、-3 */
  async attach(name: string, data: Uint8Array): Promise<string> {
    const dir = join(this.dir, 'attachments')
    await fs.mkdir(dir, { recursive: true })
    const n = safeName(name)
    const dot = n.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, '']
    const tmp = join(dir, `.${process.pid}-${++count}.tmp`)
    await fs.writeFile(tmp, data)
    try {
      for (let i = 1; ; i++) {
        const as = i === 1 ? n : `${stem}-${i}${ext}`
        // link は、同じ名前があれば失敗する。だから途中のファイルも、上書きも起きない
        try { await fs.link(tmp, join(dir, as)); return as } catch (e) {
          const code = (e as NodeJS.ErrnoException).code
          if (code === 'EEXIST') continue
          if (code !== 'EPERM' && code !== 'ENOTSUP' && code !== 'ENOSYS') throw e
          try { await fs.copyFile(tmp, join(dir, as), constants.COPYFILE_EXCL); return as } catch (x) { if ((x as NodeJS.ErrnoException).code !== 'EEXIST') throw x }
        }
      }
    } finally { await fs.rm(tmp, { force: true }) }
  }
  attachPath(file: string): string {
    if (!/^[^/\\]+$/.test(file) || file.startsWith('.')) throw new Error('名前が正しくありません')
    return join(this.dir, 'attachments', file)
  }
  onChange(f: () => void): void {
    this.close()
    let t: NodeJS.Timeout | undefined
    this.watcher = watch(this.dir, (_, file) => {
      if (file && !String(file).endsWith('.md')) return
      clearTimeout(t)
      t = setTimeout(f, 40)
    })
    this.watcher.on('error', () => {})
  }
  close(): void { this.watcher?.close(); this.watcher = undefined }
}
