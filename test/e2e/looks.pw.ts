// 狭い幅（スマホの並び）と、英語・ロシア語・特大の文字で崩れないか
import { expect, test } from '@playwright/test'
import * as dates from '../../core/dates.ts'
import { ago, day, plain, read, start, today } from './helper.ts'
const shot = process.env.SHOTS
const seed = (v: string) => { day(v, ago(1), '昨日の話。\n\nりんごが高かった。'); day(v, today, 'うーん、傘どうしよう。\n降るかもって言ってたけど、\n今は晴れてるし。\n\nまあ荷物になるくらいなら、\n濡れてもいいか。\n\n---\n\nそういえば、りんごが安かった。') }
const fits = 'document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".top, .bar, .tabs, .foot")].every((e) => e.scrollWidth <= e.clientWidth + 1)'
test('スマホの並び', async () => {
  const r = await start({ size: [390, 844], seed })
  const { page } = r
  await expect(page.locator('body')).toHaveClass(/phone/)
  const box = page.getByRole('textbox', { name: '今日に書く' })
  await box.fill('1行目'); await box.press('Enter'); await box.pressSequentially('2行目')
  await page.getByRole('button', { name: '送る' }).click()
  await expect.poll(() => plain(read(r, today))).toContain('1行目\n2行目\n')
  if (shot) await page.screenshot({ path: `${shot}/p-day.png` })
  await page.getByRole('button', { name: 'まとめる', exact: true }).click()
  const area = page.getByRole('textbox', { name: '目次に書く' })
  await area.pressSequentially('傘は持たない'); await page.getByRole('button', { name: '足す' }).click()
  await expect(page.locator('.mine .li')).toHaveCount(1)
  await area.press('Space'); await area.pressSequentially('晴れているなら迷う'); await page.getByRole('button', { name: '足す' }).click()
  await expect.poll(() => read(r, today)).toContain('- [1](#1) 傘は持たない\n  - [1](#1) 晴れているなら迷う\n')
  if (shot) await page.screenshot({ path: `${shot}/p-sum.png` })
  expect(await page.evaluate(fits)).toBe(true)
  await page.getByRole('button', { name: '終わる' }).click()
  await page.locator('.datebtn').click()
  await expect(page.locator('.upper')).toBeVisible()
  expect(await page.locator('.sections section').count()).toBe(dates.parent(ago(1)) === dates.parent(today) ? 2 : 1)
  if (shot) await page.screenshot({ path: `${shot}/p-week.png` })
  expect(await page.evaluate(fits)).toBe(true)
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.getByRole('button', { name: 'すべての設定' }).click()
  if (shot) await page.screenshot({ path: `${shot}/p-settings.png` })
  expect(r.errors).toEqual([])
  await r.app.close()
})
for (const lang of ['en', 'ru']) for (const size of [[1280, 800], [390, 844]] as [number, number][]) test(`${lang} ${size[0]}`, async () => {
  const r = await start({ size, seed, settings: { lang, size: 'huge' } })
  for (const p of [{ v: 'day', name: today }, { v: 'sum', name: today }, { v: 'upper', name: dates.parent(today)! }, { v: 'search' }, { v: 'settings' }, { v: 'ai', name: today }]) {
    await r.page.evaluate((x) => window.app.go(x as never), p)
    await r.page.waitForTimeout(150)
    if (shot) await r.page.screenshot({ path: `${shot}/${lang}-${size[0]}-${p.v}.png` })
    expect.soft(await r.page.evaluate(fits), `${p.v} がはみ出す`).toBe(true)
    if (p.v !== 'day' && p.v !== 'sum' && p.v !== 'ai') expect.soft(await r.page.evaluate(() => [...document.querySelectorAll('button, h1, h2')].map((e) => e.textContent!).filter((s) => /[ぁ-んァ-ヶ]/.test(s) && s !== '日本語'))).toEqual([])
  }
  expect(r.errors).toEqual([])
  await r.app.close()
})
