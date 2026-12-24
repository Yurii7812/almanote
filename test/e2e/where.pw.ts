// まとめる画面で、今どのブロックにいるか
import { expect, test } from '@playwright/test'
import { day, read, start, today } from './helper.ts'
const shot = process.env.SHOTS
test('ブロックの見出し：押すと飛び、箇条書きを触ると左もついてくる', async () => {
  const r = await start({ size: [1280, 1500], seed: (v) => day(v, today, Array.from({ length: 120 }, (_, i) => `${i + 1}行目`).join('\n'), [[1, '一つ目'], [1, '一つ目の二'], [3, '三つ目']]) })
  const { page } = r, now = page.locator('.blockhead[aria-current]'), left = page.locator('.left')
  await page.getByRole('button', { name: 'まとめる', exact: true }).click()
  await expect(page.locator('.blockhead')).toHaveText(['ブロック1', 'ブロック2', 'ブロック3', 'ブロック4'])
  await expect(now).toHaveText('ブロック4') // 最後に書いた所
  await page.keyboard.type('四つ目')
  await page.getByRole('button', { name: 'ブロック2', exact: true }).click()
  await expect(now).toHaveText('ブロック2')
  await expect(left).toContainText('31行目')
  await page.keyboard.type('二つ目')
  if (shot) await page.screenshot({ path: `${shot}/where.png` })
  await page.getByText('一つ目の二').click()
  await expect(now).toHaveText('ブロック1')
  await expect(left).toContainText('ブロック1 / 4')
  await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('一つ目の三')
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown')
  await expect(now).toHaveText('ブロック3')
  await expect.poll(() => read(r, today)).toContain('- [1](#1) 一つ目\n- [1](#1) 一つ目の二\n- [1](#1) 一つ目の三\n- [2](#2) 二つ目\n- [3](#3) 三つ目\n- [4](#4) 四つ目\n')
  expect(read(r, today)).not.toContain('ブロック')
  expect(r.errors).toEqual([])
  await r.app.close()
})
