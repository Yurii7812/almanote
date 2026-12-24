import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import * as dates from '../../core/dates.ts'
import { plain } from '../e2e/helper.ts'

export const SERIAL = process.env.SERIAL ?? '', shot = process.env.SHOTS
if (!/^emulator-\d+$/.test(SERIAL)) throw new Error('SERIAL=emulator-… を渡してください')
export const ADB = `${process.env.ANDROID_HOME ?? `${homedir()}/Android/Sdk`}/platform-tools/adb`
export const PKG = 'net.yurii.almanote', PORT = 9333, DIR = '/sdcard/Documents/almanote', today = dates.today()
export const adb = (...a: string[]) => execFileSync(ADB, ['-s', SERIAL, ...a], { encoding: 'utf8', maxBuffer: 1e8 })
export const sh = (c: string) => adb('shell', c)
export const file = (n = today) => { try { return sh(`cat ${DIR}/${n}.md 2>/dev/null`) } catch { return '' } }
export const body = () => plain(file()).split('# ジャーナル\n\n')[1] ?? ''
export const front = () => sh('dumpsys activity activities | grep -E "topResumedActivity"')
let b: Browser | undefined
// アプリを途中で落とすので、Playwright の Android 接続（固まる）ではなく、毎回つなぎ直す
export const open = async (skip = true): Promise<Page> => {
  sh(`am start -W -n ${PKG}/.MainActivity`)
  await b?.close().catch(() => {})
  const url = `http://127.0.0.1:${PORT}`
  await expect.poll(async () => {
    try { adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${sh(`pidof ${PKG}`).trim()}`); return (await (await fetch(`${url}/json/list`)).json()).length } catch { return 0 }
  }, { timeout: 20000 }).toBe(1)
  b = await chromium.connectOverCDP(url, { noDefaults: true })
  const p = b.contexts()[0].pages()[0]
  p.setDefaultTimeout(20000)
  await p.waitForSelector('.screen')
  if (skip) { const b = p.locator('.first .btn').last(); await p.waitForTimeout(700); if (await b.count()) await b.click(); await p.evaluate(() => window.app.set({ lang: 'ja' })); await p.evaluate(() => window.app.today()) }
  return p
}
export const kill = () => { sh(`am force-stop ${PKG}`) }
export const wipe = () => { kill(); sh(`pm clear ${PKG}`); sh(`appops set ${PKG} MANAGE_EXTERNAL_STORAGE default`); sh('rm -rf /sdcard/Documents/almanote /sdcard/Documents/almanote-backup /sdcard/Documents/other') }
/** 端末の画面を、本当に押す所 */
export const point = async (p: Page, l: ReturnType<Page['locator']>): Promise<[number, number]> => {
  const b = (await l.boundingBox())!, k = await p.evaluate(() => devicePixelRatio)
  const top = await p.evaluate(() => Math.round(screen.height - innerHeight)) // 上下の帯
  const bar = +(/type=statusBars[^\n]*?frame=\[0,0\]\[\d+,(\d+)\]/.exec(sh('dumpsys window | grep statusBars'))?.[1] ?? Math.min(top * k, 136))
  return [Math.round((b.x + b.width / 2) * k), Math.round((b.y + b.height / 2) * k + bar)]
}
export const snap = (n: string) => { if (shot) execFileSync('sh', ['-c', `${ADB} -s ${SERIAL} exec-out screencap -p > ${shot}/a-${n}.png`]) }

export const unhook = async () => { await b?.close().catch(() => {}); adb('forward', '--remove', `tcp:${PORT}`) }
export const say = async (p: Page, t: string) => { await p.getByRole('textbox', { name: '今日に書く' }).fill(t); await p.getByRole('button', { name: '送る' }).click() }
