// まとめる画面で見返す：書いてある所は、そのまま読める
import { expect, test } from '@playwright/test'
import { day, read, start, today } from './helper.ts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as dates from '../../core/dates.ts'
test('左を読み進めると右もついてくる。Enter で右へ', async () => {
  const r = await start({ size: [1280, 1500], seed: (v) => day(v, today, Array.from({ length: 60 }, (_, i) => `${i + 1}行目`).join('\n'), [[1, '一つ目'], [2, '二つ目']]) })
  const { page } = r, now = page.locator('.blockhead[aria-current]'), left = page.locator('.read')
  await page.getByRole('button', { name: 'まとめる', exact: true }).click()
  await expect(now).toHaveAttribute('data-id', '2')
  const before = read(r, today)
  await left.hover()
  await page.mouse.wheel(0, -100)
  await expect(now).toHaveAttribute('data-id', '1')
  await page.waitForTimeout(300)
  await left.click({ position: { x: 300, y: 100 } })
  for (let i = 0; i < 8 && await now.getAttribute('data-id') !== '2'; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(80) }
  await expect(now).toHaveAttribute('data-id', '2')
  await expect(left).toBeFocused()
  expect(read(r, today)).toBe(before) // 見返すだけでは変わらない
  await page.keyboard.press('Enter')
  await page.keyboard.type('の続き')
  await expect.poll(() => read(r, today)).toContain('- [2](#2) 二つ目の続き\n')
  expect(r.errors).toEqual([])
  await r.app.close()
})
test('週：もう書いてある日は、そのまとめの上で開く', async () => {
  const w = dates.parent(today)!
  const r = await start({ size: [1280, 800], seed: (v) => { day(v, today, '文'); writeFileSync(join(v, `${w}.md`), `---\ncreated: ${today}\n---\n# ${w}\n\n# [${dates.label(today)}](${today}.md)\n- 結論\n`) } })
  const { page } = r
  await page.locator('.datebtn').click()
  await page.getByRole('button', { name: 'まとめる', exact: true }).click()
  await expect(page.locator('.cm-line')).toHaveText(['•結論'])
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('足す')
  await expect.poll(() => read(r, w)).toContain('- 結論\n- 足す\n')
  await r.app.close()
})
