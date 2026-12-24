// 画面版と仮のスマホを、本当につないで合わせる
import { expect, test, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { read, start } from '../e2e/helper.ts'
import { ADB, adb, body, DIR, file, kill, open, PKG, say, SERIAL, sh, snap, today, unhook, wipe } from './helper.ts'
test.afterAll(unhook)

const usb = { ALMANOTE_ADB: ADB, ALMANOTE_SERIAL: SERIAL }
const settings = async (p: Page) => { await p.getByRole('button', { name: '設定', exact: true }).click(); await p.getByRole('button', { name: 'すべての設定' }).click() }
test('QR でつなぐ → 両方の言葉が入る → 書くと届く → 窓なし・USB でも合う', async () => {
  wipe()
  sh(`pm grant ${PKG} android.permission.CAMERA`)
  let p = await open()
  await say(p, 'スマホで先に書いた')
  await expect.poll(body).toContain('スマホで先に書いた')
  const r = await start({ size: [1100, 800], env: usb })
  await r.page.getByRole('textbox', { name: '今日に書く' }).fill('PCで先に書いた')
  await r.page.keyboard.press('Enter')
  await expect.poll(() => read(r, today)).toContain('PCで先に書いた')
  mkdirSync(join(r.vault, 'attachments'), { recursive: true })
  writeFileSync(join(r.vault, 'attachments', '図.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))

  // PC に QR を出し、それをスマホのカメラに写す
  await settings(r.page)
  await r.page.getByRole('button', { name: 'スマホと合わせる' }).click()
  await expect(r.page.locator('.qr')).toBeVisible()
  if (process.env.SHOTS) await r.page.screenshot({ path: `${process.env.SHOTS}/pc-pair.png` })
  const image = await r.page.locator('.qr').evaluate((c) => (c as HTMLCanvasElement).toDataURL())
  await settings(p)
  await p.getByRole('button', { name: 'PCと合わせる' }).click()
  await expect.poll(() => p.locator('video').evaluate((v) => (v as HTMLVideoElement).videoWidth), { timeout: 15000 }).toBeGreaterThan(0) // 本物のカメラの道
  snap('scan')
  await p.getByRole('button', { name: '戻る' }).click()
  await p.evaluate(async (src) => {
    const i = new Image(); i.src = src; await i.decode()
    const c = document.createElement('canvas'); c.width = 640; c.height = 480
    const x = c.getContext('2d')!
    const draw = () => { x.fillStyle = '#999'; x.fillRect(0, 0, 640, 480); x.imageSmoothingEnabled = false; x.setTransform(1, 0.05, -0.05, 1, 150, 60); x.drawImage(i, 0, 0, 340, 340); x.setTransform(1, 0, 0, 1, 0, 0) }
    setInterval(draw, 50)
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(20)
  }, image)
  await p.getByRole('button', { name: 'PCと合わせる' }).click()
  await expect(p.getByRole('button', { name: '今すぐ合わせる' })).toBeVisible({ timeout: 15000 })
  await expect.poll(body, { timeout: 15000 }).toContain('PCで先に書いた')
  await expect.poll(() => read(r, today)).toContain('スマホで先に書いた')
  await expect.poll(() => file() === read(r, today)).toBe(true)
  await expect.poll(() => sh(`ls ${DIR}/attachments`)).toContain('図.png')
  await expect(r.page.getByText(/最後に合わせた時刻 \d\d:\d\d/)).toBeVisible({ timeout: 15000 })
  snap('paired')
  if (process.env.SHOTS) await r.page.screenshot({ path: `${process.env.SHOTS}/pc-paired.png` })

  // どちらで書いても届く
  await p.getByRole('button', { name: '戻る' }).click(); await p.getByRole('button', { name: '戻る' }).click()
  await say(p, 'スマホから')
  await expect.poll(() => read(r, today), { timeout: 8000 }).toContain('スマホから')
  await r.page.keyboard.press('Escape'); await r.page.keyboard.press('Escape')
  await r.page.getByRole('textbox', { name: '今日に書く' }).fill('PCから')
  await r.page.keyboard.press('Enter')
  await expect(p.getByText('PCから')).toBeVisible({ timeout: 15000 })

  // PC を閉じる：理由と、すること1つ。スマホでは書ける
  await r.app.close()
  await say(p, '離れて書いた')
  await settings(p)
  await expect(p.getByText('合っていません')).toBeVisible({ timeout: 15000 }).catch(async () => { await p.getByRole('button', { name: '戻る' }).click(); await settings(p); await expect(p.getByText('合っていません')).toBeVisible() })
  await p.getByRole('button', { name: 'PCと合わせる' }).click()
  await expect(p.getByText(/PC に届きません/)).toBeVisible({ timeout: 20000 })
  snap('far')

  // 窓なし（Vim・Neovim から）でも合う。住所が分からなくなっていても、USB で届く
  kill()
  const conf = join(r.home, 'app'), f = join(conf, 'sync.json'), s = JSON.parse(readFileSync(f, 'utf8'))
  writeFileSync(f, JSON.stringify({ ...s, usb: true }))
  const pc = JSON.parse(sh(`su 0 cat /data/data/${PKG}/files/sync/pc`))
  sh(`echo '${Buffer.from(JSON.stringify({ ...pc, at: ['10.99.99.99'], good: '10.99.99.99' })).toString('base64')}' | su 0 sh -c "base64 -d > /data/data/${PKG}/files/sync/pc"`)
  const bg = spawn(process.execPath, ['dist/sync.mjs'], { env: { PATH: process.env.PATH, HOME: r.home, ALMANOTE_APP_CONFIG: conf, ...usb }, stdio: ['pipe', 'inherit', 'inherit'] })
  const gone = new Promise((x) => bg.on('exit', x))
  p = await open()
  await expect.poll(() => read(r, today), { timeout: 30000 }).toContain('離れて書いた')
  expect(file()).toBe(read(r, today))
  bg.stdin.end() // Vim が終わると、これも終わる
  expect(await gone).toBe(0)
})

test('USB：つなぐだけで、入れる → スマホで許す → 合う → 新しくする', async () => {
  test.skip(!process.env.APK, 'APK を渡した時だけ')
  wipe()
  adb('uninstall', PKG)
  // 公開しているページの代わり
  const apk = readFileSync(process.env.APK!), now = JSON.parse(readFileSync('package.json', 'utf8')).version as string
  let version = now
  const web = createServer((q, r) => { r.end(q.url === '/VERSION' ? version : q.url === '/SHA256SUMS' ? `${createHash('sha256').update(apk).digest('hex')}  almanote.apk\n` : apk) })
  await new Promise<void>((f) => web.listen(0, '127.0.0.1', f))
  const r = await start({ size: [1100, 900], env: { ...usb, ALMANOTE_APP_URL: `http://127.0.0.1:${(web.address() as { port: number }).port}` } }), { page } = r
  await page.getByRole('textbox', { name: '今日に書く' }).fill('PCの文'); await page.keyboard.press('Enter')
  await settings(page)
  await page.getByRole('button', { name: 'スマホと合わせる' }).click()
  await expect(page.getByText('アプリはまだ入っていません')).toBeVisible({ timeout: 15000 })
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pc-usb.png` })
  await page.getByRole('button', { name: 'アプリを入れる' }).click()
  await expect(page.getByText('スマホの画面で「合わせる」を押してください。')).toBeVisible({ timeout: 90000 })
  const p = await open(false)
  await expect(p.locator('.ask')).toBeVisible({ timeout: 10000 })
  snap('ask')
  expect(sh(`ls ${DIR} 2>/dev/null || true`)).not.toContain(today) // 許すまでは、何も行き来しない
  await p.locator('.ask .dark').click()
  await p.waitForTimeout(500)
  await expect(p.locator('.first')).toHaveCount(0)
  await expect.poll(body, { timeout: 20000 }).toContain('PCの文')
  await expect(page.getByText(/最後に合わせた時刻 \d\d:\d\d/)).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: '今すぐ合わせる' })).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'アプリを新しくする' }).click()
  await expect(page.getByText('今のが最新です')).toBeVisible({ timeout: 15000 })
  // 新しい版があれば入れ直し、書いたものと組は残る
  version = '99.0.0'
  await page.getByRole('button', { name: 'アプリを新しくする' }).click()
  await expect(page.getByText('新しくしました')).toBeVisible({ timeout: 90000 })
  expect(body()).toContain('PCの文')
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: '今日に書く' }).fill('あとから'); await page.keyboard.press('Enter')
  await settings(page)
  await page.getByRole('button', { name: 'スマホと合わせる' }).click()
  await page.getByRole('button', { name: '今すぐ合わせる' }).click()
  await expect.poll(body, { timeout: 25000 }).toContain('あとから')
  await r.app.close()
  web.close()
})
