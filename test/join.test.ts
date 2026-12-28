// 改行の決まり（almanote.nvim・スマホの句読点アプリと同じ例文 breaks.txt）。モデルは使わない
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { tidyLines } from '../core/punct.ts'

test.each(readFileSync('test/breaks.txt', 'utf8').slice(0, -1).split('\n===\n').map((c) => c.split('\n---\n')))('%s', (src, want) => {
  expect(tidyLines(src)).toBe(want)
})

test('長すぎる1文は「、」で空ける', () => {
  expect(tidyLines('朝のうちに洗濯を終わらせて、昼からは部屋の片付けを進めて、思ったより時間がかかったので、夕方は近くの店まで歩いて行ったんだけど、帰りに雨が降ってきたから、急いで戻って早めに寝ることにした。')).toBe('朝のうちに洗濯を終わらせて、昼からは部屋の片付けを進めて、思ったより時間がかかったので、\n\n夕方は近くの店まで歩いて行ったんだけど、帰りに雨が降ってきたから、急いで戻って早めに寝ることにした。')
})
