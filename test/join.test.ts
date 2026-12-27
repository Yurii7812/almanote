// 改行の決まり（almanote.nvim・スマホの句読点アプリと同じ例文 breaks.txt）。モデルは使わない
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { joinLines, splitLines } from '../core/punct.ts'

test.each(readFileSync('test/breaks.txt', 'utf8').slice(0, -1).split('\n===\n').map((c) => c.split('\n---\n')))('%s', (src, want) => {
  expect(splitLines(joinLines(src))).toBe(want)
})
