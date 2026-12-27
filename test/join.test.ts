// 改行し過ぎをつなぐ（almanote.nvim の tools/punct.py と同じ決まり）
import { expect, test } from 'vitest'
import { joinLines } from '../core/punct.ts'

test('文の途中で切れた行はつなぐ', () => {
  expect(joinLines('今日は朝から雨が\n降っていたので駅まで歩くのを\n\nやめてバスに\n\n乗りました')).toBe('今日は朝から雨が降っていたので駅まで歩くのをやめてバスに乗りました')
})

test('短い言葉を並べた行と、箇条書きは、そのまま', () => {
  for (const s of ['牛乳\n卵\nパン', 'やること\n掃除\n本を読むこと\n買い物', '- 牛乳を買って\n- 卵']) expect(joinLines(s)).toBe(s)
})
