// 乱数で作った編集を Neovim 版にも通し、同じ結果になるかを見る。NVIM と ALMANOTE_NVIM（almanote.nvim の場所）がある時だけ
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { diff } from '../core/diff.ts'
import * as doc from '../core/doc.ts'
import * as stamp from '../core/stamp.ts'
import { toLines } from '../core/text.ts'
import { wrap } from '../core/wrap.ts'

const { NVIM, ALMANOTE_NVIM } = process.env
let seed = +(process.env.SEED ?? 1)
const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n) }
const pick = <T>(a: T[]): T => a[rnd(a.length)]
const POOL = ['', '', '', 'あ', 'い', 'うーん、', 'うーん、どうしよう', '---', '- りんご', '- りんごとみかん', '  - 牛乳', '> 引用', '1. 一', '## 見出し',
  '```', '| a |', '===', '<a id="7"></a>', '<a id="r2"></a>', '![サムネイル](attachments/a.png)', '　', '- ', '-', '    code', '\ttab', '𠮷野家', 'あ', 'か゛']

const TALK = ['うーん、', '傘', 'どうしよう', 'かも', 'かもしれない', 'けど', 'けれど', 'でも', 'ただの', 'ただ', 'っていう話', 'っていう', 'だよね', 'から', 'ので', '。', '、', '？', '今日は', '朝から', '雨が降って', '部屋の片付けをしてた', '昔のノート', 'そういえば', '、あと', 'じゃあ', 'つまり', 'りんごが安かった', '思ってて', '𠮷野家', 'OK', ' ', '10', 'か\u3099', '見てたら', 'それでいい', 'https://a.jp/', '\n', '- ', 'する', 'です']

test.skipIf(!NVIM || !ALMANOTE_NVIM)('Neovim 版と同じ結果になる', () => {
  const day = toLines(readFileSync('fixtures/vault/2026-12-24.md', 'utf8'))
  const cases = Array.from({ length: 3000 }, () => {
    const long = rnd(4) === 0
    const base = long || rnd(2) ? [...day] : ['---', 'created: x', '---', '# 2026-12-24（木）', '[第4週（12/20〜26）](2026-12-w4.md)', '', '# ジャーナル', '']
    for (let k = rnd(long ? 90 : 12); k > 0; k--) {
      const l = pick(POOL)
      base.push(l && rnd(2) && stamp.allowed(['# ジャーナル', l])[1] ? stamp.join([{ t: '# ジャーナル' }, { t: l, c: `2026-12-24T1${rnd(9)}:0${rnd(9)}:00` }])[1] : l)
    }
    const lines = stamp.texts(stamp.parse(base))
    for (let k = rnd(8); k > 0; k--) {
      const at = rnd(lines.length + 1), n = rnd(4)
      const ins = Array.from({ length: rnd(4) }, () => rnd(3) ? pick(POOL) : pick(lines.length ? lines : ['']))
      lines.splice(at, n, ...ins)
    }
    if (!lines.length) lines.push('')
    const week = ['---', 'created: x', '---', '# 2026年', '']
    for (const n of ['2026-12-20', '2026-12-22', '2026-12-24', '2026-12-26']) if (rnd(2)) week.push(`# [${rnd(2) ? 'L' : 'x'}](${n}.md)${rnd(3) ? '' : ' 足した'}`, ...Array.from({ length: rnd(3) }, () => pick(['- a', '', 'b'])))
    return { talk: Array.from({ length: rnd(70) }, () => pick(TALK)).join(''), raw: base, lines, week, size: pick([30, 30, 3, 7]), name: pick(['2026-12-24', '2026-12-w4', '2026-12', '2026', 'index']) }
  })
  const dir = mkdtempSync(join(tmpdir(), 'parity-'))
  writeFileSync(join(dir, 'in.json'), JSON.stringify(cases))
  execFileSync(NVIM!, ['-u', 'NONE', '-l', resolve('test/parity.lua'), join(dir, 'in.json'), join(dir, 'out.json')], {
    cwd: ALMANOTE_NVIM, env: { ...process.env, XDG_CONFIG_HOME: dir, XDG_DATA_HOME: dir, XDG_STATE_HOME: dir, XDG_CACHE_HOME: dir },
  })
  const want = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'))
  const bad: Record<string, number> = {}
  let first: unknown
  cases.forEach((c, i) => {
    const e = stamp.parse(c.raw)
    const marked = doc.ensureMarks(c.lines, c.size)
    const got: Record<string, unknown> = {
      hunks: diff(stamp.texts(e), c.lines).map((h) => [h.an ? h.a + 1 : h.a, h.an, h.bn ? h.b + 1 : h.b, h.bn]),
      wrap: wrap(c.talk), marked, clean: doc.clean(marked), head: doc.ensureHead(c.lines, c.name, 'x'),
      saved: stamp.join(stamp.update(e, c.lines, '2099-01-01T00:00:00')),
      section: doc.addSection(c.week, c.name, 'L'),
    }
    for (const k of Object.keys(got)) {
      const w = JSON.stringify(want[i][k]) === '{}' ? '[]' : JSON.stringify(want[i][k])
      if (JSON.stringify(got[k]) !== w) { bad[k] = (bad[k] ?? 0) + 1; first ??= { k, i, c, want: want[i][k], got: got[k] } }
    }
  })
  if (first) writeFileSync(join(tmpdir(), 'parity-first.json'), JSON.stringify(first, null, 1))
  expect(bad).toEqual({})
}, 120000)
