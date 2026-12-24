import { _electron, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as dates from '../../core/dates.ts'
import * as doc from '../../core/doc.ts'
import { toText } from '../../core/text.ts'

export interface Run { app: ElectronApplication; page: Page; home: string; vault: string; errors: string[] }
/** 仮の HOME・仮の置き場所で起動する。本物のノートと設定、日本語入力には触らない */
export async function start(o: { home?: string; seed?: (vault: string) => void; settings?: object; size?: [number, number]; env?: Record<string, string>; first?: boolean } = {}): Promise<Run> {
  if (process.env.ALMANOTE_HEADLESS !== '1') throw new Error('npm run test:e2e で動かしてください')
  const home = o.home ?? mkdtempSync(join(tmpdir(), 'alma-e2e-'))
  const vault = join(home, 'vault'), conf = join(home, 'app')
  mkdirSync(vault, { recursive: true }); mkdirSync(conf, { recursive: true })
  o.seed?.(vault)
  if (!existsSync(join(conf, 'settings.json'))) writeFileSync(join(conf, 'settings.json'), JSON.stringify({ dir: vault, lang: 'ja', theme: 'light', ...o.settings }))
  if (!o.first && !existsSync(join(conf, 'state.json'))) writeFileSync(join(conf, 'state.json'), '{"began":"1"}')
  const env: Record<string, string> = {}
  for (const k of ['PATH', 'DISPLAY', 'XAUTHORITY', 'LANG', 'TMPDIR']) if (process.env[k]) env[k] = process.env[k]!
  const app = await _electron.launch({
    args: ['--ozone-platform=x11', '--no-sandbox', '.'],
    env: { ...env, HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_RUNTIME_DIR: home, ALMANOTE_HEADLESS: '1', ALMANOTE_APP_CONFIG: conf, TZ: 'Asia/Tokyo', ...o.env },
  })
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.waitForSelector('.screen')
  if (o.size) await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s[0], s[1]), o.size)
  return { app, page, home, vault, errors }
}
export const today = dates.today()
export const read = (r: Run, n: string) => { const p = join(r.vault, `${n}.md`); return existsSync(p) ? readFileSync(p, 'utf8') : '' }
export const plain = (s: string) => s.replace(/<time [^>]*><\/time>/g, '').replace(/^<a id="r?\d+"><\/a>\n/gm, '')
export const ago = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return dates.today(d) }
export function day(vault: string, name: string, body: string, toc: [number, string][] = []): void {
  let l = [...doc.newDay(name, `${name}T08:00:00+09:00`), ...body.split('\n').map((x, i) => (x && x !== '---' ? `<time datetime="${name}T09:${String(i % 60).padStart(2, '0')}:00"></time>${x}` : x))]
  l = doc.setToc(doc.ensureMarks(l), toc.map(([id, text]) => ({ id, ind: '', text })))
  writeFileSync(join(vault, `${name}.md`), toText(l))
}
export { cpSync }
