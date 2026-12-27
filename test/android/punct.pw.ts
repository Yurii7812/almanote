// スマホでも、句読点の無い長い文を送ると、、。が入る
import { expect, test } from '@playwright/test'
import { body, open, say, unhook, wipe } from './helper.ts'

test.afterAll(unhook)
test.beforeEach(wipe)
test('送る時に句読点を足す', async () => {
  const p = await open()
  await say(p, '今日は朝から雨が降ってたから駅まで歩くのやめてバスに乗ったんだけどかなり混んでて座れなかったでも会社にはそんなに遅れなかったから特に問題なかった')
  await expect.poll(body, { timeout: 30000 }).toContain('座れなかった。')
  expect(body()).toContain('\n\n')
})
