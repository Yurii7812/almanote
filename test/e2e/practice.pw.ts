// 最初の起動と練習。本人の置き場所には、何も書かれない
import { expect, test } from '@playwright/test'
import { readdirSync } from 'node:fs'
import { day, start, today, ago } from './helper.ts'
const shot = process.env.SHOTS
for (const size of [[1280, 800], [390, 844]] as [number, number][]) test(`練習を最後まで ${size[0]}`, async () => {
  const r = await start({ size, first: true }), { page } = r, pc = size[0] > 700
  const no = async (n: number) => expect(page.locator('.tip .at')).toHaveText(`${n} / 9`)
  await page.getByRole('button', { name: '日本語' }).click()
  if (shot) await page.screenshot({ path: `${shot}/first-${size[0]}.png` })
  await page.getByRole('button', { name: '練習する' }).click()
  await no(1)
  const say = async (x: string) => { const b = page.getByRole('textbox', { name: '今日に書く' }); await b.fill(x); if (pc) await b.press('Enter'); else await page.getByRole('button', { name: '送る' }).click() }
  await say('ひとつめ'); await no(2)
  if (shot) await page.screenshot({ path: `${shot}/tip-${size[0]}.png` })
  await say('ふたつめ'); await say('みっつめ'); await no(3)
  await page.getByRole('button', { name: '区切り', exact: true }).click(); await no(4)
  await page.getByRole('button', { name: 'まとめる', exact: true }).click(); await no(5)
  const sum = async (label: string, x: string) => { if (pc) { await expect(page.locator('.cm-content')).toBeFocused(); await page.keyboard.type(x) } else { await page.locator('.field textarea').fill(x); await page.getByRole('button', { name: '足す' }).click() } }
  await sum('目次に書く', '一言'); await no(6)
  await page.getByRole('button', { name: /^終わる/ }).click(); await no(7)
  await page.locator('.tabs').getByRole('button', { name: '週' }).click(); await no(8)
  if (shot) await page.screenshot({ path: `${shot}/week-${size[0]}.png` })
  await page.getByRole('button', { name: 'まとめる', exact: true }).click()
  await sum('', '結論'); await no(9)
  await page.locator('.tabs').getByRole('button', { name: '日', exact: true }).click()
  if (await page.locator('.sum').count()) await page.getByRole('button', { name: /^終わる/ }).click()
  const b = page.locator('.bubble').last()
  if (pc) { await b.hover(); await page.getByRole('button', { name: '返事' }).last().click() } else { await b.click({ button: 'right' }); await page.locator('.menu').getByRole('button', { name: '返事' }).click() }
  await say('返事です')
  await expect(page.getByText('これで一通りです。')).toBeVisible()
  await page.getByRole('button', { name: '書き始める' }).click()
  await expect(page.locator('.tip')).toHaveCount(0)
  await expect(page.locator('.bubble')).toHaveCount(0)
  expect(readdirSync(r.vault).filter((x) => x.endsWith('.md'))).toEqual([])
  expect(r.errors).toEqual([])
  await r.app.close()
})
test('知っている人は飛ばせる。もう書いてあれば聞かない。設定からまたできる', async () => {
  const r = await start({ size: [1280, 800], first: true })
  await r.page.getByRole('button', { name: '日本語' }).click()
  await r.page.getByRole('button', { name: '知っているので、すぐ書き始める' }).click()
  await expect(r.page.locator('.tip')).toHaveCount(0)
  await r.page.getByRole('textbox', { name: '今日に書く' }).fill('打ちかけ')
  await r.page.getByRole('button', { name: '設定', exact: true }).click(); await r.page.getByRole('button', { name: 'すべての設定' }).click()
  await r.page.getByRole('button', { name: '練習', exact: true }).click()
  await expect(r.page.locator('.tip')).toBeVisible()
  await expect(r.page.getByRole('textbox', { name: '今日に書く' })).toHaveValue('')
  await r.page.getByRole('button', { name: '練習をやめる' }).click()
  await expect(r.page.getByRole('textbox', { name: '今日に書く' })).toHaveValue('打ちかけ')
  await r.app.close()
  const q = await start({ first: true, seed: (v) => { day(v, ago(1), '前の日'); day(v, today, 'あ') } })
  await q.page.waitForTimeout(500)
  await expect(q.page.locator('.first')).toHaveCount(0)
  await q.app.close()
})
