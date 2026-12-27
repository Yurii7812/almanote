// 見えている範囲が1つのブロック・Ctrl＋矢印・よく切り替えるもの・ページの改行
import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as dates from '../../core/dates.ts'
import * as doc from '../../core/doc.ts'
import { ago, day, plain, read, start, today } from './helper.ts'
const shot = process.env.SHOTS
/** 目印の無い長い日 */
const raw = (v: string, n = 120, name = today) => writeFileSync(join(v, `${name}.md`), [...doc.newDay(name, `${name}T08:00:00+09:00`), ...Array.from({ length: n }, (_, i) => (i % 9 === 8 ? '' : `文${i + 1}。`)), ''].join('\n'))
const marks = (s: string) => [...s.matchAll(/<a id="(\d+)"><\/a>\n(?:<time[^>]*><\/time>)?(.*)/g)].map((m) => [m[1], m[2]])

for (const size of [[1280, 800], [390, 844]] as [number, number][]) test(`1画面＝1ブロック。目次から飛ぶと、見えていた所 ${size[0]}`, async () => {
  const r = await start({ size, seed: (v) => raw(v) })
  const { page } = r, before = read(r, today), left = page.locator('.read')
  const sum = () => page.getByRole('button', { name: 'まとめる', exact: true }).click()
  const label = page.locator('.status .at')
  await sum()
  await expect(label).toHaveText(/\d+ \/ \d+/)
  const n = +(await label.textContent())!.split('/ ')[1]
  expect(n).toBeGreaterThan(3)
  // どのブロックも、1画面に収まっている
  for (let i = 0; i < n; i++) {
    expect(await left.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThan(4)
    await expect(page.locator('.more')).toHaveText('')
    if (i < n - 1) await page.getByRole('button', { name: '前へ' }).click()
  }
  await expect(label).toHaveText(`1 / ${n}`)
  await page.getByRole('button', { name: '終わる' }).click()
  await page.waitForTimeout(700)
  expect(read(r, today)).toBe(before) // 見ただけでは、何も付かない
  // 2つ目に書く
  await sum()
  for (let i = 0; i < n - 2; i++) await page.getByRole('button', { name: '前へ' }).click()
  await expect(label).toHaveText(`2 / ${n}`)
  const seen = await left.locator('.ln').allTextContents()
  if (size[0] > 700) await page.keyboard.type('二つ目の話')
  else { await page.getByRole('textbox', { name: '目次に書く' }).fill('二つ目の話'); await page.getByRole('button', { name: '足す' }).click() }
  await expect.poll(() => read(r, today)).toContain('- [2](#2) 二つ目の話\n')
  expect(marks(read(r, today))).toEqual([['1', '文1。'], ['2', seen[0]]]) // 書いた所より後ろには付かない
  await expect(label).toHaveText(`2 / ${n}`)
  expect(await left.locator('.ln').allTextContents()).toEqual(seen)
  await page.getByRole('button', { name: '終わる' }).click()
  await page.evaluate(() => { document.querySelector('.scroll')!.scrollTop = 0 })
  await page.locator('.toc .li').click()
  await expect.poll(() => page.evaluate((s) => {
    const el = [...document.querySelectorAll('.say [data-i]')].find((x) => x.textContent === s)!
    return Math.round(el.getBoundingClientRect().top - document.querySelector('.scroll')!.getBoundingClientRect().top)
  }, seen[0])).toBeLessThan(30)
  // 開き直しても、分け方は同じ
  await sum()
  await expect(label).toHaveText(`${n} / ${n}`)
  expect(r.errors).toEqual([])
  await r.app.close()
})

test('Tab で1画面ずつ。見えている行いっぱいが1ブロック', async () => {
  const r = await start({ size: [1280, 800], seed: (v) => raw(v) }), { page } = r, left = page.locator('.read')
  await page.getByRole('button', { name: 'まとめる', exact: true }).click()
  const at = page.locator('.status .at')
  await expect(at).toHaveText(/\d+ \/ \d+/)
  await expect(page.locator('.cm-content')).toBeFocused()
  const n = +(await at.textContent())!.split('/ ')[1], all: string[] = []
  for (let i = n - 1; i > 0; i--) { await page.keyboard.press('Shift+Tab'); await expect(at).toHaveText(`${i} / ${n}`) }
  for (let i = 1; i <= n; i++) {
    await expect(at).toHaveText(`${i} / ${n}`)
    all.push(...await left.locator('.ln').allTextContents())
    // 最後のほかは、もう1行も入らないところまで詰まっている（空行1つ分は残ることがある）
    if (i < n) { expect(await left.evaluate((e) => e.getBoundingClientRect().bottom - e.lastElementChild!.getBoundingClientRect().bottom)).toBeLessThan(60); await page.keyboard.press('Tab') }
  }
  expect(all.filter(Boolean)).toEqual(Array.from({ length: 120 }, (_, i) => (i % 9 === 8 ? '' : `文${i + 1}。`)).filter(Boolean)) // 抜けも重なりも無い
  await r.app.close()
})

test('書いて送っても、30行ごとの目印は付かない', async () => {
  const r = await start({ seed: (v) => raw(v, 80) })
  const box = r.page.getByRole('textbox', { name: '今日に書く' })
  await box.fill('続き'); await box.press('Enter')
  await expect.poll(() => read(r, today)).toContain('続き')
  expect(read(r, today)).not.toContain('<a id')
  await r.app.close()
})

test('Ctrl＋矢印：階層と日付を動く。まとめる画面は開いたまま', async () => {
  const r = await start({ size: [1280, 800], seed: (v) => { raw(v, 120, ago(1)); day(v, today, 'あ') } })
  const { page } = r, w = dates.parent(today)!
  const here = () => page.evaluate(() => { const h = window.app.here as { v: string; name: string }; return `${h.v} ${h.name}` })
  const go = async (k: string, to: string) => { await page.keyboard.press(`Control+Arrow${k}`); await expect.poll(here).toBe(to); await page.waitForTimeout(120) }
  await go('Left', `day ${ago(1)}`)
  // 見ていた所に戻る
  await page.evaluate(() => { document.querySelector('.scroll')!.scrollTop = 900 })
  await page.waitForTimeout(100)
  const top = () => page.evaluate(() => { const t = document.querySelector('.scroll')!.getBoundingClientRect().top; const e = [...document.querySelectorAll('.bubble')].find((x) => x.getBoundingClientRect().bottom > t)!; return [e.textContent, Math.round(e.getBoundingClientRect().top - t)] })
  const was = await top()
  await go('Up', `upper ${dates.parent(ago(1))}`)
  await go('Down', `day ${ago(1)}`)
  await expect.poll(top).toEqual(was)
  await go('Right', `day ${today}`)
  await go('Up', `upper ${w}`)
  await go('Up', `upper ${dates.parent(w)}`)
  await go('Down', `upper ${w}`)
  await go('Down', `day ${today}`)
  // まとめる画面
  await page.getByRole('button', { name: 'まとめる', exact: true }).click()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('要点')
  const width = () => page.locator('.left').evaluate((e) => e.getBoundingClientRect().width)
  const wide = await width(), tabs = await page.locator('.tabs').boundingBox()
  await go('Up', `sum ${w}`)
  expect(read(r, today)).toContain('(#1) 要点\n') // 打った分は残る
  expect(await width()).toBe(wide)
  expect(await page.locator('.tabs').boundingBox()).toEqual(tabs)
  await expect(page.locator('.read')).toContainText('要点')
  await go('Up', `sum ${dates.parent(w)}`)
  await go('Up', `sum ${dates.parent(dates.parent(w)!)}`)
  await go('Up', 'sum index')
  await page.keyboard.press('Control+ArrowUp')
  for (const n of [dates.parent(dates.parent(w)!), dates.parent(w), w]) await go('Down', `sum ${n}`)
  await go('Down', `sum ${today}`)
  await go('Left', `sum ${ago(1)}`)
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '前へ' }).click()
  const at = await page.locator('.status .at').textContent()
  await go('Up', `sum ${dates.parent(ago(1))}`)
  await go('Down', `sum ${ago(1)}`)
  await expect(page.locator('.status .at')).toHaveText(at!)
  // 上の「日・週・月・年」でも、まとめる画面のまま
  await page.locator('.tabs').getByRole('button', { name: '月', exact: true }).click()
  await expect.poll(here).toBe(`sum ${dates.parent(dates.parent(ago(1))!)}`)
  if (shot) await page.screenshot({ path: `${shot}/sum-month.png` })
  await page.keyboard.press('Control+q')
  await expect.poll(here).toBe(`upper ${dates.parent(dates.parent(ago(1))!)}`)
  expect(r.errors).toEqual([])
  await r.app.close()
})

test('設定のアイコン：小さい窓で切り替える', async () => {
  const r = await start({ size: [1280, 800], seed: (v) => { day(v, ago(1), '昨日の話'); day(v, today, 'あ') } })
  const { page } = r, sw = (name: string) => page.getByRole('switch', { name })
  await page.getByRole('button', { name: '設定', exact: true }).click()
  if (shot) await page.screenshot({ path: `${shot}/quick.png` })
  await sw('Ctrl＋矢印で移動').click()
  await sw('話した言葉の改行').click()
  await expect(sw('話した言葉の改行')).toHaveAttribute('aria-checked', 'false') // 続けて変えられる
  await sw('前の日も続けて見せる').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.quick')).toHaveCount(0)
  await expect(page.getByText('昨日の話')).toHaveCount(0)
  const box = page.getByRole('textbox', { name: '今日に書く' })
  await box.fill('いち に'); await page.keyboard.press('Control+ArrowLeft')
  await page.waitForTimeout(200)
  expect(await box.evaluate((e: HTMLTextAreaElement) => e.selectionStart)).toBe(3) // いつもの、単語ごとの動き
  await r.app.close()
})

test('ページ：長い文を貼ると改行し、1回戻すと元の1行', async () => {
  const r = await start({ settings: { write: 'page' }, seed: (v) => day(v, today, 'あ') })
  const long = 'きょうは朝から雨が降っていてでも傘を忘れてしまったので駅まで走っていったけど結局濡れてしまって疲れたから帰りに甘いものを買って帰ることにした'
  await r.page.locator('.cm-content').focus()
  await r.page.keyboard.press('Control+End')
  const paste = () => r.page.evaluate((x) => { const d = new DataTransfer(); d.setData('text/plain', x); document.querySelector('.cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, long)
  await paste()
  const body = () => plain(read(r, today)).split('# ジャーナル\n')[1]
  await expect.poll(() => body().replace(/[\n、。]/g, ''), { timeout: 15000 }).toContain(long) // 文字は1つも変えない。句読点は後から足すので、待つ
  await expect.poll(body).toContain('。')
  expect(body()).not.toContain(long)
  await r.page.keyboard.press('Control+z')
  await expect.poll(body).toContain(long)
  await r.app.close()
})
