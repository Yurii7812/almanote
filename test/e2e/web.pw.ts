// 網：書く・つなぐ・横から引用・残す・直す
import { expect, test } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { extract } from '../../core/web.ts'
import { ago, day, plain, read, start, today, type Run } from './helper.ts'
const shot = process.env.SHOTS
const files = (r: Run) => readdirSync(join(r.vault, 'attachments')).filter((f) => f.startsWith('web-')).sort()
const inside = (r: Run, f: string) => extract(new Uint8Array(readFileSync(join(r.vault, 'attachments', f))))
const seed = (v: string) => { day(v, ago(1), '牛乳が切れてた。\n\nりんごが高かった。\n1個で200円もする。', [[1, 'りんごは高い']]); day(v, today, '傘どうしよう。\n\nまあ濡れてもいいか。', [[1, '傘は荷物になるなら持たない']]) }
test('真っ白から書いて、横から引用し、閉じると md と画像に残る', async () => {
  const r = await start({ size: [1280, 800], seed }), { page } = r, words = page.locator('.word')
  await page.getByRole('button', { name: '網を書く' }).click()
  await expect(words).toHaveCount(0)
  await page.locator('.web-board').click({ position: { x: 300, y: 300 } })
  await page.keyboard.type('雨'); await page.keyboard.press('Tab')
  await page.keyboard.type('濡れる'); await page.keyboard.press('Enter')
  await page.keyboard.type('傘'); await page.keyboard.press('Escape')
  await expect(words).toHaveCount(3); await expect(page.locator('.web-lines [data-line]')).toHaveCount(2)
  const lines = page.locator('.web-lines [data-line]'), board = page.locator('.web-board'), pane = (await board.boundingBox())!
  const c = async (t: string) => { const b = (await words.filter({ hasText: t }).first().boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const }
  const drag = async (a: readonly [number, number], b: readonly [number, number], button: 'left' | 'right' = 'left') => { await page.mouse.move(...a); await page.mouse.down({ button }); await page.mouse.move(...b, { steps: 6 }); await page.mouse.up({ button }) }
  // 書いている（選んでいる）まま横を押すと、つながって入る
  await words.filter({ hasText: /^傘$/ }).click()
  await page.locator('.web-row', { hasText: '荷物になる' }).click()
  await expect(words).toHaveCount(4); await expect(lines).toHaveCount(3)
  await expect(words.last()).toContainText(`${today.slice(5)}(1)`)
  // 選んでいなければ、離れて置かれる。検索からも
  await page.keyboard.press('Escape')
  await page.locator('.web-pick input').fill('りんご')
  await page.locator('.web-row', { hasText: 'りんごは高い' }).click()
  await expect(words).toHaveCount(5); await expect(lines).toHaveCount(3)
  // リンクだけ：選んでいる言葉に付く
  await words.filter({ hasText: /^雨$/ }).click()
  await page.locator('.web-ref').first().click()
  await expect(words).toHaveCount(5); await expect(words.filter({ hasText: '雨' })).toContainText(`${ago(1).slice(5)}(1)`)
  await page.keyboard.press('Escape')
  // 左でなぞると線。もう一度なぞると外れる
  await drag(await c('りんごは高い'), await c('濡れる')); await expect(lines).toHaveCount(4)
  await drag(await c('りんごは高い'), await c('濡れる')); await expect(lines).toHaveCount(3)
  await page.keyboard.press('Control+z'); await expect(lines).toHaveCount(4)
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+y'); await expect(lines).toHaveCount(4)
  // 右でなぞると動く
  const was = await c('りんごは高い')
  await drag(was, [was[0] + 60, was[1] + 90], 'right')
  expect(await c('りんごは高い')).toEqual([was[0] + 60, was[1] + 90])
  // 色：選んで数字キー（出ている印は無い）。右クリックでも
  await expect(page.locator('.web-colors')).toHaveCount(0)
  await page.keyboard.press('4'); await expect(words.filter({ hasText: 'りんごは高い' })).toHaveClass(/ f4/)
  await words.filter({ hasText: '濡れる' }).click({ button: 'right' })
  if (shot) await page.screenshot({ path: `${shot}/web-menu.png` })
  await page.locator('.web-menu').getByRole('button', { name: '背景 2' }).click(); await expect(words.filter({ hasText: '濡れる' })).toHaveClass(/ f2/)
  await page.keyboard.press('Escape')
  // 線：押して選び、数字で種類、R で逆向き。右クリックでも
  const m = async () => { const d = await lines.first().evaluate((g) => { const p = g.querySelector<SVGPathElement>('.hit')!, q = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM()!); return [q.x, q.y] as const }); return d }
  await page.mouse.click(...await m()); await expect(page.locator('.edge.on')).toHaveCount(1)
  await page.keyboard.press('2'); await expect(page.locator('.edge.k-arrow')).toHaveCount(1)
  await page.keyboard.press('r')
  await page.mouse.click(...await m(), { button: 'right' })
  if (shot) await page.screenshot({ path: `${shot}/web-line.png` })
  await page.locator('.web-menu').getByRole('button', { name: '色 7' }).click(); await expect(page.locator('.edge.c7')).toHaveCount(1)
  await page.mouse.dblclick(...await m()); await expect(page.locator('.web-label')).toBeFocused(); await page.keyboard.type('だから'); await page.keyboard.press('Enter'); await expect(page.locator('.edge text')).toHaveText('だから')
  // 空いている所からなぞると、囲んだものを選ぶ。写して貼る
  await page.keyboard.press('Escape')
  await drag([pane.x + 5, pane.y + 5], [pane.x + pane.width - 5, pane.y + pane.height - 80]); await expect(page.locator('.word.on')).toHaveCount(5)
  await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v'); await expect(words).toHaveCount(10); await expect(lines).toHaveCount(8)
  await page.keyboard.press('Delete'); await expect(words).toHaveCount(5); await expect(lines).toHaveCount(4)
  await page.locator('.web-title').fill('雨の日')
  if (shot) await page.screenshot({ path: `${shot}/web.png` })
  // 左に出し入れしても、網は動かない
  const still = await words.first().boundingBox()
  await page.getByRole('button', { name: '横に出す' }).click(); await expect(page.locator('.web-side')).toBeHidden()
  expect(await words.first().boundingBox()).toEqual(still)
  await page.getByRole('button', { name: '横に出す' }).click(); await expect(page.locator('.web-side')).toBeVisible()
  expect(await words.first().boundingBox()).toEqual(still)
  await page.locator('.top').getByRole('button', { name: '戻る' }).click()
  await expect(page.locator('.bubble').last()).toContainText('web:雨の日')
  if (shot) await page.screenshot({ path: `${shot}/web-day.png` })
  const line = (f: string) => `[web:雨の日](attachments/${f}) [${ago(1)}(1)](${ago(1)}.md#1) [${today}(1)](${today}.md#1)\n`
  expect(plain(read(r, today))).toContain(`まあ濡れてもいいか。\n\n${line(`web-${today}.png`)}`)
  const net = (await inside(r, `web-${today}.png`))!, id = (t: string) => net.words.find((w) => w.text === t)!.id
  expect(net.words).toHaveLength(5); expect(net.words[id('濡れる')].fill).toBe(2)
  expect(net.lines[0]).toEqual([id('濡れる'), id('雨'), 1, 7, 'だから'])
  // 開いて、何もしなければ変わらない
  const before = read(r, today)
  const link = page.locator('.bubble a', { hasText: 'web:' })
  await link.click(); await expect(words).toHaveCount(5)
  await page.keyboard.press('Escape'); await expect(link).toBeVisible()
  expect(read(r, today)).toBe(before); expect(files(r)).toHaveLength(1)
  // 直すと、その1行だけが新しい画像を指す。前の画像も残る
  await link.click()
  await words.filter({ hasText: '濡れる' }).click(); await page.keyboard.press('End'); await page.keyboard.type('かも'); await page.keyboard.press('Escape')
  // 元の所を開いて、戻ると、網の同じ所
  await page.keyboard.press('Escape')
  const at = await words.filter({ hasText: '荷物になる' }).boundingBox()
  await words.filter({ hasText: '荷物になる' }).click({ button: 'right' })
  await page.locator('.web-menu').getByRole('button', { name: '元の所を開く' }).click()
  await expect(page.locator('.flash')).toContainText('傘どうしよう')
  await page.keyboard.press('Escape')
  await expect(words).toHaveCount(5)
  expect(await words.filter({ hasText: '荷物になる' }).boundingBox()).toEqual(at)
  await page.keyboard.press('Escape')
  await expect(link).toBeVisible()
  expect(files(r)).toEqual([`web-${today}-2.png`, `web-${today}.png`])
  expect(read(r, today)).toBe(before.replace(`web-${today}.png`, `web-${today}-2.png`))
  expect((await inside(r, `web-${today}-2.png`))!.words.map((w) => w.text)).toContain('濡れるかも')
  expect(r.errors).toEqual([])
  await r.app.close()
})
test('打っている途中で切れても、次に開いた時に入っている。閉じるボタンでも残る', async () => {
  let r = await start({ size: [400, 800], seed })
  await r.page.getByRole('button', { name: '網を書く' }).click()
  if (shot) await r.page.screenshot({ path: `${shot}/web-phone-new.png` })
  await r.page.locator('.web-board').click({ position: { x: 100, y: 200 } })
  await r.page.keyboard.type('途中の言葉')
  await r.page.waitForTimeout(500)
  r.app.process().kill('SIGKILL')
  r = await start({ home: r.home, size: [400, 800] })
  await expect(r.page.locator('.bubble a', { hasText: 'web' })).toHaveCount(1)
  expect((await inside(r, files(r)[0]))!.words[0].text).toBe('途中の言葉')
  await r.page.locator('.bubble a', { hasText: 'web' }).click()
  await r.page.locator('.word').click()
  await r.page.getByRole('button', { name: '横に出す' }).click()
  await r.page.locator('.web-row').first().click()
  await r.page.waitForTimeout(150)
  if (shot) await r.page.screenshot({ path: `${shot}/web-phone.png` })
  await r.page.getByRole('button', { name: '操作' }).click()
  await r.page.waitForTimeout(100)
  if (shot) await r.page.screenshot({ path: `${shot}/web-phone-menu.png` })
  await r.page.keyboard.press('3')
  await r.page.keyboard.press('Tab')
  await r.page.keyboard.type('最後')
  await Promise.all([r.app.waitForEvent('close'), r.app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 0) })])
  expect(files(r)).toHaveLength(2)
  expect((await inside(r, `web-${today}-2.png`))!.words.map((w) => w.text)).toEqual(['途中の言葉', '傘は荷物になるなら持たない', '最後'])
  expect((await inside(r, `web-${today}-2.png`))!.words[0].fill).toBe(3)
  expect(read(r, today).match(/\[web/g)).toHaveLength(1)
})
