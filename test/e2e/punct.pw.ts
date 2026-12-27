// 句読点の無い長い文を送ると、、。と改行が入り、「戻す」で打ったとおりになる
import { expect, test } from '@playwright/test'
import { existsSync } from 'node:fs'
import { plain, read, start, today } from './helper.ts'

const TALK = '今日は朝から雨が降ってたから駅まで歩くのやめてバスに乗ったんだけどかなり混んでて座れなかったでも会社にはそんなに遅れなかったから特に問題なかった'

test('送る時に句読点を足し、戻せる', async () => {
  test.skip(!existsSync('assets/punct/model.onnx'), 'node tools/model.mjs')
  const r = await start()
  const area = r.page.getByRole('textbox', { name: '今日に書く' })
  await area.fill(TALK)
  await area.press('Enter')
  await expect.poll(() => plain(read(r, today)), { timeout: 15000 }).toContain('でも')
  const got = plain(read(r, today))
  expect(got).toContain('座れなかった。')
  expect(got).toContain('\n\nでも')
  await r.page.getByRole('button', { name: '戻す' }).click()
  await expect.poll(() => plain(read(r, today))).toContain(TALK)
  expect(r.errors).toEqual([])
  await r.app.close()
})
