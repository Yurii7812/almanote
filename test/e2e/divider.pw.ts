// 区切りを消す・入力欄のキー・日週月年の位置
import { expect, test } from '@playwright/test'
import * as dates from '../../core/dates.ts'
import { ago, day, plain, read, start, today } from './helper.ts'
const body = (r: Parameters<typeof read>[0], n = today) => plain(read(r, n)).split('# ジャーナル\n')[1]

test('区切りは × で消せて、戻せる', async () => {
  const r = await start({ seed: (v) => day(v, today, 'あ\n\n---\n\nい\n\n---\n\nう') })
  const { page } = r, all = body(r)
  await expect(page.locator('.rule')).toHaveCount(2)
  const x = page.getByRole('button', { name: '区切りを消す' }).nth(1)
  await expect(x).toHaveCSS('opacity', '0')
  await page.locator('.rule').nth(1).hover()
  await expect(x).toHaveCSS('opacity', '1')
  await x.click()
  await expect.poll(() => body(r)).toBe('\nあ\n\n---\n\nい\n\nう\n')
  await page.getByRole('button', { name: '戻す' }).click()
  await expect.poll(() => body(r)).toBe(all)
  await page.locator('.rule').first().click({ button: 'right' })
  await page.locator('.menu').getByRole('button', { name: '区切りを消す' }).click()
  await expect.poll(() => body(r)).toBe('\nあ\n\nい\n\n---\n\nう\n')
  expect(r.errors).toEqual([])
  await r.app.close()
})

test('Ctrl+J・Ctrl+L・Ctrl+I', async () => {
  const r = await start({ seed: (v) => { day(v, ago(1), '昨日'); day(v, today, Array.from({ length: 60 }, (_, i) => `文${i}`).join('\n\n')) } })
  const { page } = r, box = page.getByRole('textbox', { name: '今日に書く' }), scroll = page.locator('.scroll.chat')
  const rules = () => body(r).split('\n---').length - 1
  const top = () => scroll.evaluate((e) => e.scrollTop), left = () => scroll.evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight)
  await expect.poll(left).toBeLessThan(4)
  await box.blur()
  await scroll.evaluate((e) => { e.scrollTop = 600 })
  await page.keyboard.press('Control+i')
  await expect(box).toBeFocused()
  expect(await top()).toBe(600)
  await box.blur()
  await page.keyboard.press('Control+j')
  await expect(box).toBeFocused()
  await expect.poll(left).toBeLessThan(4)
  expect(rules()).toBe(0)
  await page.keyboard.press('Control+j')
  await expect.poll(rules).toBe(1)
  await page.keyboard.press('Control+j') // 続けて押しても2本にしない
  await box.fill('次の話'); await box.press('Enter')
  await expect.poll(() => body(r)).toContain('\n---\n\n次の話\n')
  await box.blur()
  await page.keyboard.press('Control+l')
  await expect.poll(rules).toBe(2)
  await expect(box).toBeFocused()
  // 前の日・週にいたら、今日の最後尾へ。区切りは入らない
  for (const p of [{ v: 'day', name: ago(1) }, { v: 'upper', name: dates.parent(today)! }, { v: 'search' }]) {
    await page.evaluate((x) => window.app.go(x as never), p)
    await page.keyboard.press('Control+j')
    await expect(box).toBeFocused()
    await expect(page.locator(`section[data-day="${today}"]`)).toBeVisible()
    await expect.poll(left).toBeLessThan(4)
  }
  expect(rules()).toBe(2)
  expect(r.errors).toEqual([])
  await r.app.close()
})

for (const vim of [false, true]) test(`ページでも同じキー（Vim ${vim}）`, async () => {
  const r = await start({ settings: { write: 'page', vim }, seed: (v) => day(v, today, 'あ\n\nい') })
  const { page } = r
  await page.evaluate(() => { const s = getSelection()!; s.removeAllRanges(); (document.activeElement as HTMLElement).blur() })
  await page.keyboard.press('Control+j')
  await expect(page.locator('.cm-editor')).toHaveClass(/cm-focused/)
  expect(body(r)).toBe('\nあ\n\nい\n')
  await page.keyboard.press('Control+j')
  await expect.poll(() => body(r)).toContain('い\n\n---')
  if (vim) await page.keyboard.press('i')
  await page.keyboard.type('う')
  await expect.poll(() => body(r)).toBe('\nあ\n\nい\n\n---\n\nう\n')
  await r.app.close()
})

test('日・週・月・年・index は、押しても動かない', async () => {
  const r = await start({ seed: (v) => { day(v, ago(1), '昨日'); day(v, today, 'あ') } })
  const at = () => r.page.locator('.tabs button').evaluateAll((l) => l.map((b) => { const x = b.getBoundingClientRect(); return [x.left, x.top, x.width] }))
  const icons = async () => Promise.all(['まとめる', '検索', '設定'].map(async (name) => (await r.page.getByRole('button', { name, exact: true }).boundingBox())!.x))
  const want = await at(), want2 = await icons()
  expect(want.length).toBe(5)
  for (const n of ['週', '月', '年', 'index', '日']) {
    await r.page.locator('.tabs').getByRole('button', { name: n, exact: true }).click()
    await expect(r.page.locator('.tabs [aria-current=page]')).toHaveText(n)
    expect(await at()).toEqual(want)
    expect(await icons()).toEqual(want2)
  }
  await r.app.close()
})

test('前の日を続けて見せるかは、設定で切り替わる', async () => {
  const r = await start({ seed: (v) => { day(v, ago(1), '昨日の話'); day(v, today, 'あ') } })
  await expect(r.page.getByText('昨日の話')).toBeVisible()
  await r.page.getByRole('button', { name: '設定', exact: true }).click()
  await r.page.getByRole('button', { name: 'すべての設定' }).click()
  await r.page.getByRole('group', { name: '前の日も続けて見せる' }).getByRole('button', { name: '隠す' }).click()
  await r.page.evaluate(() => window.app.today())
  await expect(r.page.getByText('あ', { exact: true })).toBeVisible()
  await r.page.waitForTimeout(400)
  await expect(r.page.getByText('昨日の話')).toHaveCount(0)
  await r.app.close()
})
