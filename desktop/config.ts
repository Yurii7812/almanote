// 設定と置き場所。Neovim 版（~/.config/almanote）とは別の所に置き、vault の場所とマニュアルだけを一緒に使う
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as dates from '../core/dates.ts'
import type { Manual, Settings } from '../core/host.ts'
import { readText, writeText } from './files.ts'

/** Neovim 版の設定の置き場所（stdpath('config')、NVIM_APPNAME=almanote） */
export function nvimConfig(env = process.env, platform = process.platform): string {
  if (env.XDG_CONFIG_HOME) return join(env.XDG_CONFIG_HOME, 'almanote')
  if (platform === 'win32') return join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'almanote')
  return join(homedir(), '.config', 'almanote')
}
export type Saved = Partial<Settings> & { dir?: string }

export class Config {
  readonly dir: string
  constructor(dir: string) { this.dir = dir }
  private async json<T>(f: string): Promise<T | undefined> {
    const t = await readText(join(this.dir, f))
    if (t === null) return
    try { return JSON.parse(t) as T } catch {
      // 壊れていたら、消さずに横へよける
      await fs.rename(join(this.dir, f), join(this.dir, `${f}.broken-${Date.now()}`))
    }
  }
  async settings(): Promise<Saved> { return await this.json<Saved>('settings.json') ?? {} }
  async save(s: Saved): Promise<void> {
    await writeText(join(this.dir, 'settings.json'), JSON.stringify({ ...await this.settings(), ...s }, null, 2) + '\n')
  }
  async state(): Promise<Record<string, string>> { return await this.json<Record<string, string>>('state.json') ?? {} }
  async saveState(s: Record<string, string>): Promise<void> { await writeText(join(this.dir, 'state.json'), JSON.stringify(s)) }

  /** 決まっている置き場所。ALMANOTE_DIR ＞ この設定 ＞ Neovim 版が決めた場所 */
  async place(): Promise<string | undefined> {
    if (process.env.ALMANOTE_DIR) return process.env.ALMANOTE_DIR
    return (await this.settings()).dir ?? await this.nvimPlace()
  }
  async nvimPlace(): Promise<string | undefined> {
    return (await readText(join(nvimConfig(), 'vault')))?.split('\n')[0].trim() || undefined
  }
  private manualPath(m: Manual) { return join(nvimConfig(), m === 'toc' ? 'toc-manual.md' : 'manual.md') }
  manual(m: Manual): Promise<string | null> { return readText(this.manualPath(m)) }
  async saveManual(m: Manual, text: string | null): Promise<void> {
    if (text === null) await fs.rm(this.manualPath(m), { force: true })
    else await writeText(this.manualPath(m), text)
  }

  /** 1日に1回、置き場所の外に控えを取る。30日分 */
  async backup(vault: string, today = dates.today()): Promise<void> {
    const root = join(this.dir, 'backup'), to = join(root, today), tmp = `${to}.part`
    if (await fs.stat(to).catch(() => undefined) || !await fs.stat(vault).catch(() => undefined)) return
    await fs.rm(tmp, { recursive: true, force: true })
    await fs.mkdir(tmp, { recursive: true, mode: 0o700 })
    for (const f of await fs.readdir(vault)) if (f.endsWith('.md')) await fs.copyFile(join(vault, f), join(tmp, f))
    // 添付は大きいので、前の日から増えた分だけ写し、残りは同じ実体を指す
    const from = join(vault, 'attachments')
    const old = (await fs.readdir(root)).filter((d) => dates.kind(d) === 'day' && d < today).sort()
    const last = old.length ? join(root, old[old.length - 1], 'attachments') : undefined
    const files = await fs.readdir(from).catch(() => [])
    if (files.length) await fs.mkdir(join(tmp, 'attachments'))
    for (const f of files) {
      const s = await fs.stat(join(from, f))
      if (!s.isFile() || f.startsWith('.')) continue
      const p = last && join(last, f)
      const same = p && await fs.stat(p).then((x) => x.size === s.size && Math.abs(x.mtimeMs - s.mtimeMs) < 2000, () => false)
      if (same) try { await fs.link(p, join(tmp, 'attachments', f)); continue } catch { /* 写す */ }
      await fs.copyFile(join(from, f), join(tmp, 'attachments', f))
      await fs.utimes(join(tmp, 'attachments', f), s.atime, s.mtime)
    }
    await fs.rename(tmp, to)
    for (const d of [...old, today].slice(0, -30)) await fs.rm(join(root, d), { recursive: true, force: true })
  }
}
