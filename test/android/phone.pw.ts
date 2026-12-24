// 仮のスマホ（エミュレーター）で通す。SERIAL=emulator-5584 npm run test:android
// 本物のスマホには触らない：emulator- で始まる物だけ
import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import * as dates from '../../core/dates.ts'
import { plain } from '../e2e/helper.ts'

const SERIAL = process.env.SERIAL ?? '', shot = process.env.SHOTS
if (!/^emulator-\d+$/.test(SERIAL)) throw new Error('SERIAL=emulator-… を渡してください')
const ADB = `${process.env.ANDROID_HOME ?? `${homedir()}/Android/Sdk`}/platform-tools/adb`
const PKG = 'net.yurii.almanote', PORT = 9333, DIR = '/sdcard/Documents/almanote', today = dates.today()
const adb = (...a: string[]) => execFileSync(ADB, ['-s', SERIAL, ...a], { encoding: 'utf8', maxBuffer: 1e8 })
const sh = (c: string) => adb('shell', c)
const file = (n = today) => { try { return sh(`cat ${DIR}/${n}.md 2>/dev/null`) } catch { return '' } }
const body = () => plain(file()).split('# ジャーナル\n\n')[1] ?? ''
const front = () => sh('dumpsys activity activities | grep -E "topResumedActivity"')
let b: Browser | undefined
// アプリを途中で落とすので、Playwright の Android 接続（固まる）ではなく、毎回つなぎ直す
const open = async (): Promise<Page> => {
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
  return p
}
const kill = () => { sh(`am force-stop ${PKG}`) }
const wipe = () => { kill(); sh(`pm clear ${PKG}`); sh(`appops set ${PKG} MANAGE_EXTERNAL_STORAGE default`); sh('rm -rf /sdcard/Documents/almanote /sdcard/Documents/almanote-backup /sdcard/Documents/other') }
/** 端末の画面を、本当に押す所 */
const point = async (p: Page, l: ReturnType<Page['locator']>): Promise<[number, number]> => {
  const b = (await l.boundingBox())!, k = await p.evaluate(() => devicePixelRatio)
  const top = await p.evaluate(() => Math.round(screen.height - innerHeight)) // 上下の帯
  const bar = +(/type=statusBars[^\n]*?frame=\[0,0\]\[\d+,(\d+)\]/.exec(sh('dumpsys window | grep statusBars'))?.[1] ?? Math.min(top * k, 136))
  return [Math.round((b.x + b.width / 2) * k), Math.round((b.y + b.height / 2) * k + bar)]
}
const snap = (n: string) => { if (shot) execFileSync('sh', ['-c', `${ADB} -s ${SERIAL} exec-out screencap -p > ${shot}/a-${n}.png`]) }

test.afterAll(async () => { await b?.close().catch(() => {}); adb('forward', '--remove', `tcp:${PORT}`) })
test.beforeEach(wipe)
const say = async (p: Page, t: string) => { await p.getByRole('textbox', { name: '今日に書く' }).fill(t); await p.getByRole('button', { name: '送る' }).click() }

test('書く・まとめる・検索・返事・戻る', async () => {
  let p = await open()
  expect(front()).toContain(PKG) // 許しを頼む画面が、いきなり出ない
  sh(`input tap ${(await point(p, p.getByRole('textbox', { name: '今日に書く' }))).join(' ')}`)
  await p.waitForTimeout(1500)
  sh('input text hello')
  await expect(p.getByRole('textbox', { name: '今日に書く' })).toHaveValue('hello')
  await p.waitForTimeout(800)
  snap('keyboard')
  await say(p, '傘どうしよう。\n今は晴れてるし。')
  await expect.poll(body).toBe('傘どうしよう。\n今は晴れてるし。\n')
  await p.getByRole('button', { name: '区切り' }).click()
  await expect.poll(body).toContain('\n---\n')
  await say(p, 'りんごが安かった。')
  await expect.poll(body).toContain('---\n\nりんごが安かった。\n')
  const long = 'きょうはあさからあめがふっていてでもかさをわすれてしまったのでえきまではしっていったけどけっきょくぬれてしまってつかれたからかえりにあまいものをかってかえることにした'
  await say(p, long)
  await expect.poll(() => body().replaceAll('\n', '')).toContain(long)
  expect(body()).not.toContain(long) // 改行されている
  snap('day')
  await p.getByRole('button', { name: 'まとめる', exact: true }).click()
  await p.getByRole('textbox', { name: '目次に書く' }).fill('傘は持たない')
  await p.getByRole('button', { name: '足す' }).click()
  await expect.poll(file).toContain('- [1](#1) 傘は持たない\n')
  snap('sum')
  await p.getByRole('button', { name: '終わる' }).or(p.getByRole('button', { name: '戻る' })).first().click()
  await p.getByRole('button', { name: '検索' }).click()
  await p.locator('input').first().fill('りんご')
  await expect(p.locator('mark').first()).toHaveText('りんご')
  snap('search')
  // 端末の「戻る」：検索 → 日 → アプリの外
  sh('input keyevent 4'); await p.waitForTimeout(500)
  if (await p.locator('input').count()) sh('input keyevent 4') // 1回目はキーボードを閉じるだけのことがある
  await expect(p.locator('.composer')).toBeVisible()
  // 横へなでると返事
  const [, y] = await point(p, p.getByText('りんごが安かった。').last())
  sh(`input swipe 900 ${y} 400 ${y} 300`)
  await expect(p.locator('.composer .to')).toContainText('りんごが安かった。')
  await say(p, 'また買う')
  await expect.poll(body).toMatch(/\n\[りんごが安かった。.*\]\(.*#r\d+\)\nまた買う\n/)
  await p.waitForTimeout(400)
  snap('reply')
  sh('input keyevent 4'); await p.waitForTimeout(600); sh('input keyevent 4')
  await expect.poll(front).not.toContain(PKG)
  p = await open()
  await expect(p.getByText('また買う')).toBeVisible()
})

test('書いている途中で落としても、言葉が残る', async () => {
  let p = await open()
  await say(p, '送った文')
  await expect.poll(body).toContain('送った文')
  for (let i = 0; i < 8; i++) {
    // 送った直後に落とす：全部入るか、打ちかけに残るか
    await p.getByRole('textbox', { name: '今日に書く' }).fill(`続き${i}`)
    await p.waitForTimeout(400)
    await p.evaluate(() => document.querySelector<HTMLElement>('.send')!.click())
    if (i) await p.waitForTimeout(i * 8)
    kill()
    p = await open()
    const draft = await p.getByRole('textbox', { name: '今日に書く' }).inputValue()
    expect(body() + draft).toContain(`続き${i}`)
    expect(file()).toMatch(/^---\ncreated: .*\n---\n# /)
  }
  await p.getByRole('textbox', { name: '今日に書く' }).fill('打ちかけの文')
  await p.waitForTimeout(400)
  kill()
  p = await open()
  await expect(p.getByRole('textbox', { name: '今日に書く' })).toHaveValue('打ちかけの文')
  // 送った文は、欠けも、重なりもない
  for (let i = 0; i < 7; i++) expect(body().split(`続き${i}`).length - 1).toBeLessThanOrEqual(1)
  expect(sh(`ls -A ${DIR}`)).not.toContain('.part')
})

test('外で書かれたらすぐ出る。明るさ・添付・控え', async () => {
  const p = await open()
  await say(p, 'ここで書いた')
  await expect.poll(body).toContain('ここで書いた')
  sh(`printf '\\n外で書いた\\n' >> ${DIR}/${today}.md`)
  await expect(p.getByText('外で書いた')).toBeVisible({ timeout: 4000 })
  await say(p, 'その後')
  await expect.poll(body).toBe('ここで書いた\n\n外で書いた\n\nその後\n')
  await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 700
    const x = c.getContext('2d')!, i = x.createImageData(900, 700)
    for (let k = 0; k < i.data.length; k++) i.data[k] = k % 4 === 3 ? 255 : Math.random() * 255
    x.putImageData(i, 0, 0)
    const b = new Uint8Array(await (await new Promise<Blob>((f) => c.toBlob((z) => f(z!), 'image/png'))).arrayBuffer())
    ;(window as never as { size: number }).size = b.length
    await window.app.attach([{ name: '写 真.png', data: b }, { name: '写 真.png', data: b }])
  })
  await expect.poll(body).toContain('![](attachments/写_真-2.png)')
  expect(+sh(`stat -c %s ${DIR}/attachments/写_真.png`)).toBe(await p.evaluate(() => (window as never as { size: number }).size))
  await expect.poll(() => p.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.naturalWidth === 900).length)).toBe(2)
  sh('cmd uimode night yes')
  await expect.poll(() => p.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(17, 17, 17)')
  await p.getByRole('button', { name: '設定' }).click()
  await expect(p.getByText('Documents/almanote')).toBeVisible()
  await p.waitForTimeout(500)
  snap('settings-dark')
  sh('cmd uimode night no')
  await expect.poll(() => p.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)')
  await p.getByRole('button', { name: /控え/ }).click()
  await p.waitForTimeout(1500)
  expect(front()).toContain('documentsui')
  snap('backup')
  expect(sh(`ls /sdcard/Documents/almanote-backup`)).toContain(today)
})

test('入れ直した後：前の文が見えない間は上書きせず、許すと見える', async () => {
  const APK = 'android/app/build/outputs/apk/debug/app-debug.apk'
  let p = await open()
  await say(p, '前に書いた')
  await expect.poll(body).toContain('前に書いた')
  adb('uninstall', PKG); adb('install', APK)
  sh(`am start -W -n ${PKG}/.MainActivity`)
  await expect.poll(front).toContain('settings')
  snap('allow')
  sh('input keyevent 4')
  p = await open()
  await say(p, '入れ直してから')
  await p.waitForTimeout(1500)
  expect(sh(`su 0 cat /data/media/0/Documents/almanote/${today}.md`)).toContain('前に書いた')
  sh('input keyevent 4')
  sh(`appops set ${PKG} MANAGE_EXTERNAL_STORAGE allow`)
  kill() // 許しを変えると、端末はアプリを落とす
  p = await open()
  await expect(p.getByText('前に書いた')).toBeVisible()
  const box = p.getByRole('textbox', { name: '今日に書く' })
  await expect(box).toHaveValue('入れ直してから')
  await p.getByRole('button', { name: '送る' }).click()
  await expect.poll(body).toBe('前に書いた\n\n入れ直してから\n')
})
