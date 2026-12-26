// 押す → 戻る。同じ所をもう一度押すか、Esc で、押す前とまったく同じ画面に戻る
import { expect, test, type Page } from '@playwright/test'
import { ago, day, read, start, today } from './helper.ts'
const long = (n: number) => Array.from({ length: 30 }, (_, i) => `見本 ${n}-${i}。\nりんごの話。`).join('\n\n')
const seed = (v: string) => { for (let n = 0; n < 4; n++) day(v, ago(n), long(n), [[1, `要点${n}`]]) }
const see = (p: Page) => p.evaluate(() => {
  const s = document.querySelector('.scroll')!.getBoundingClientRect().top, e = [...document.querySelectorAll('.bubble')].find((x) => x.getBoundingClientRect().bottom > s)
  return { v: window.app.here.v, text: e?.textContent, top: e && Math.round((e.getBoundingClientRect().top - s) / 4), draft: document.querySelector<HTMLTextAreaElement>('.composer textarea')?.value }
})
const box = (p: Page, sel: string) => p.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2].map(Math.round) })
const ICONS = { まとめる: '.sum', 網を書く: '.web' }
for (const [kind, size] of [['PC', [1280, 800]], ['スマホの幅', [400, 800]]] as const) test(`${kind}：同じ所をもう一度押すと戻る`, async () => {
  const r = await start({ size: [...size], seed }), { page } = r
  await page.locator('.composer textarea').fill('書きかけ')
  const middle = async (k = 0.5) => { await page.evaluate((k) => { const s = document.querySelector('.scroll')!; s.scrollTop = Math.round((s.scrollHeight - s.clientHeight) * k) }, k); await page.waitForTimeout(200); return see(page) }
  for (const from of [today, ago(2)]) {
    if (from !== today) await page.evaluate((n) => window.app.go({ v: 'day', name: n }), from)
    for (const k of [0.5, 0.97]) for (const [name, view] of Object.entries(ICONS)) for (const how of ['同じ所', 'Esc']) {
      const was = await middle(k), date = await box(page, '.datebtn .d'), at = await box(page, `.top [aria-label="${name}"]`)
      await page.mouse.click(at[0], at[1])
      await expect(page.locator(view)).toBeVisible()
      if (view === '.sum') { await expect(page.locator('.read')).toContainText('見本'); expect(await box(page, '.datebtn .d')).toEqual(date) }
      if (how === 'Esc') await page.keyboard.press('Escape'); else await page.mouse.click(at[0], at[1])
      await expect(page.locator(view)).toHaveCount(0)
      await expect.poll(() => see(page), `${from} ${k} ${name} ${how}`).toEqual(was)
      expect(await box(page, `.top [aria-label="${name}"]`)).toEqual(at)
    }
    const was = await middle()
    await page.locator('.top').getByRole('button', { name: '検索' }).click()
    await page.keyboard.press('Escape')
    await expect.poll(() => see(page)).toEqual(was)
    await page.getByRole('button', { name: '設定', exact: true }).click()
    await page.getByRole('button', { name: 'すべての設定' }).click()
    await page.locator('.settings .top').getByRole('button', { name: '戻る' }).click()
    await expect.poll(() => see(page)).toEqual(was)
    await page.locator('.tabs').getByRole('button', { name: '週', exact: true }).click()
    await expect(page.locator('.upper')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect.poll(() => see(page)).toEqual(was)
  }
  for (let n = 0; n < 4; n++) expect(read(r, ago(n))).not.toContain('web')
  // Ctrl+J：前の日にいても、今日の一番下
  await page.keyboard.press('Control+j')
  await expect(page.locator('.datebtn')).toContainText(today.slice(8))
  await expect(page.locator('.bubble').last()).toBeInViewport()
  await expect(page.locator('.composer textarea')).toBeFocused()
  expect(r.errors).toEqual([])
  await r.app.close()
})
test('週をまとめて戻る。‹ › は、戻る先に積まない', async () => {
  const r = await start({ size: [1280, 800], seed }), { page } = r
  await page.getByRole('button', { name: '前へ' }).click(); await page.waitForTimeout(100)
  await page.getByRole('button', { name: '前へ' }).click(); await page.waitForTimeout(100)
  await page.locator('.tabs').getByRole('button', { name: '週', exact: true }).click()
  await expect(page.locator('.upper')).toBeVisible()
  const at = await box(page, '.top [aria-label="まとめる"]')
  await page.mouse.click(at[0], at[1]); await expect(page.locator('.sum')).toBeVisible()
  await expect(page.locator('.cm-content')).toBeFocused(); await page.keyboard.type('結論')
  await page.mouse.click(at[0], at[1]); await expect(page.locator('.sections')).toContainText('結論')
  await page.keyboard.press('Escape')
  await expect(page.locator('.datebtn')).toContainText(ago(2).slice(8))
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)
  await expect(page.locator('.datebtn')).toContainText(ago(2).slice(8))
  expect(r.errors).toEqual([])
  await r.app.close()
})
