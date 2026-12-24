// 保存している最中に外で書かれ、さらに続きを打つ。どれも残る
import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as doc from '../../core/doc.ts'
import { toLines, toText } from '../../core/text.ts'
import { day, plain, read, start, today, type Run } from './helper.ts'

/** 保存の前に外で書かれ、終わるまで時間がかかるようにする */
const slow = (r: Run) => r.page.evaluate(() => {
  const s = window.app.store, save = s.save.bind(s)
  s.save = async (...a) => { (window as never as { saving: number }).saving = 1; await new Promise((f) => setTimeout(f, 400)); const c = await save(...a); await new Promise((f) => setTimeout(f, 600)); (window as never as { saving: number }).saving = 2; return c }
})
const state = (r: Run, n: number) => r.page.waitForFunction((x) => (window as never as { saving: number }).saving === x, n)

test('ページ', async () => {
  const r = await start({ size: [1280, 800], settings: { write: 'page' }, seed: (v) => day(v, today, '初めから') })
  await slow(r)
  await r.page.keyboard.type('、あ')
  await state(r, 1)
  writeFileSync(join(r.vault, `${today}.md`), read(r, today) + '\n外の文\n')
  await r.page.waitForTimeout(700)
  await r.page.keyboard.type('い')
  await r.page.waitForTimeout(3500)
  expect(plain(read(r, today)).split('# ジャーナル\n\n')[1]).toBe('初めから、あい\n\n外の文\n')
  await expect(r.page.locator('.cm-content')).toContainText('外の文')
  expect(r.errors).toEqual([])
  await r.app.close()
})
test('まとめる', async () => {
  const r = await start({ size: [1280, 800], seed: (v) => day(v, today, '初めから', [[1, '前から']]) })
  await r.page.getByRole('button', { name: 'まとめる', exact: true }).click()
  await slow(r)
  await r.page.locator('.write .cm-content').click()
  await r.page.keyboard.press('Control+End')
  await r.page.keyboard.type('、あ')
  await state(r, 1)
  const l = toLines(read(r, today))
  writeFileSync(join(r.vault, `${today}.md`), toText(doc.setToc(l, [...doc.parse(l).items, { id: 1, ind: '', text: '外の目次' }])))
  await r.page.waitForTimeout(700)
  await r.page.keyboard.type('い')
  await r.page.waitForTimeout(3500)
  expect(read(r, today)).toContain('- [1](#1) 前から、あい\n- [1](#1) 外の目次\n')
  await expect(r.page.locator('.write')).toContainText('外の目次')
  expect(r.errors).toEqual([])
  await r.app.close()
})
