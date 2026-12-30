import { rmSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as doc from '../core/doc.ts'
import { fromDisk, toDisk } from '../core/disk.ts'
import * as ops from '../lite/ops.ts'
import { merge } from '../lite/usb.ts'

const day = ['# 2026-12-30（水）', '', doc.JOURNAL, '', '傘の話。', '', '---', '', '靴の話。', '']

describe('小さい版の動き', () => {
  it('目次の形は、行って戻って同じ', () => {
    const inner = [doc.TOC, '', '- [1](#1) 傘の話', '  - [2](#2) a[0] のこと', '- [3](#3) 閉じない ] 字', '', doc.JOURNAL, '- [本文](#1)'].join('\n')
    expect(toDisk(inner).split('\n')[2]).toBe('- [傘の話](#1)')
    expect(toDisk(inner).split('\n')[4]).toBe('- [3](#3) 閉じない ] 字')
    expect(fromDisk(toDisk(inner))).toBe(inner)
  })
  it('区切り・移動・目次に入れる', () => {
    expect(ops.move(day, 4, 1, false)).toBe(8)
    expect(ops.move(day, 8, -1, false)).toBe(4)
    const a = ops.addToc(day, 4, '傘')!
    expect(a.lines.join('\n')).toContain('- [1](#1) 傘')
    expect(a.lines[a.row]).toBe('傘の話。')
    expect(ops.move(a.lines, 0, 1, true)).toBe(a.lines.indexOf('靴の話。'))
    // もう一度入れると、題を直す
    expect(ops.addToc(a.lines, a.row, '雨')!.lines.filter((l) => doc.item(l)).length).toBe(1)
    const r = ops.insertRule([...day.slice(0, 5)], 4)
    expect(r.lines).toEqual([...day.slice(0, 5), '', '---', '', ''])
  })
  it('リンクの上に、文があれば空行', () => {
    expect(ops.insertLink(day, 8, '[x](y.md)', 'day').lines.slice(8, 11)).toEqual(['靴の話。', '', '[x](y.md)'])
    expect(ops.insertLink(['# t', '', '- 一'], 2, '[x](y.md)', 'week').lines).toEqual(['# t', '', '- 一', '- [x](y.md)'])
    expect(ops.insertLink([doc.JOURNAL, '', '---', ''], 3, '[x](y.md)', 'day').lines).toEqual([doc.JOURNAL, '', '---', '[x](y.md)'])
  })
})

describe('USB で合わせる', () => {
  it('両方で足した文が、両方に残る。添付と名前をつけたファイルも写る', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lite-'))
    const pc = join(root, 'pc'), phone = join(root, 'phone'), state = join(root, 'state')
    mkdirSync(pc); mkdirSync(join(phone, 'attachments'), { recursive: true })
    const head = '---\ncreated: 2026-12-30\n---\n# 2026-12-30（水）\n[第5週（12/27〜31）](2026-12-w5.md)\n\n'
    const toc = '# 目次\n\n- [傘の話](#1)\n\n'
    writeFileSync(join(pc, '2026-12-30.md'), `${head}${toc}# ジャーナル\n\n<a id="1"></a>\n<time datetime="2026-12-30T07:00:00"></time>傘の話。\n`)
    writeFileSync(join(pc, 'DJ.md'), '# DJ\n\n- 一つ\n')
    ;(await merge(phone, pc, state))()
    expect(readFileSync(join(phone, '2026-12-30.md'), 'utf8')).toContain('- [傘の話](#1)')
    expect(readFileSync(join(phone, 'DJ.md'), 'utf8')).toBe('# DJ\n\n- 一つ\n')
    const add = (d: string, t: string, s: string) => writeFileSync(join(d, '2026-12-30.md'), readFileSync(join(d, '2026-12-30.md'), 'utf8') + `\n<time datetime="2026-12-30T${t}"></time>${s}\n`)
    add(pc, '08:00:00', 'PCで書いた。')
    add(phone, '09:00:00', 'スマホで書いた。')
    writeFileSync(join(phone, 'attachments', 'a.jpg'), 'JPG')
    ;(await merge(phone, pc, state))()
    for (const d of [pc, phone]) {
      const t = readFileSync(join(d, '2026-12-30.md'), 'utf8')
      expect(t).toContain('PCで書いた。')
      expect(t).toContain('スマホで書いた。')
      expect(t).toContain('- [傘の話](#1)')
      expect(t).not.toContain('[1](#1)')
    }
    expect(existsSync(join(pc, 'attachments', 'a.jpg'))).toBe(true)
    const before = readFileSync(join(pc, '2026-12-30.md'), 'utf8')
    ;(await merge(phone, pc, state))()
    expect(readFileSync(join(pc, '2026-12-30.md'), 'utf8')).toBe(before)
  })
})

describe('名前をつけたファイル', () => {
  it('作った場所のリンクだけが「作った場所」', () => {
    const day = ['# ジャーナル', '', '<a id="1"></a>', '[あ](あ.md)', '', '[あ](あ.md)']
    const body = ['# あ', '', '[2026-12-30(1)](2026-12-30.md#1)', '']
    expect(ops.madeHere(day, '2026-12-30', 3, 'あ', body)).toBe(true)
    expect(ops.madeHere(day, '2026-12-30', 5, 'あ', body)).toBe(false)
    expect(ops.madeHere(day, '2026-12-29', 3, 'あ', body)).toBe(false)
    const line = ['# ジャーナル', '', '<a id="r1"></a>', '[あ](あ.md)', '', '[あ](あ.md)']
    const back = ['# あ', '', '[2026-12-30(1)](2026-12-30.md#r1)', '']
    expect(ops.madeHere(line, '2026-12-30', 3, 'あ', back)).toBe(true)
    expect(ops.madeHere(line, '2026-12-30', 5, 'あ', back)).toBe(false)
  })
  it('目次は、そのファイルの中に作る', () => {
    const v = ops.ensureBody(['# あ', '', '[2026年](2026.md)', '', '本の話', ''], 4)
    expect(v.lines).toEqual(['# あ', '', '[2026年](2026.md)', '', '# 目次', '', '# 本文', '', '本の話', ''])
    const e = ops.addToc(v.lines, v.row)!
    expect(e.lines).toContain('- [1](#1) 本の話')
    expect(e.lines.indexOf('- [1](#1) 本の話')).toBeLessThan(e.lines.indexOf('# 本文'))
  })
  it('名前を変えても、古い名前は戻ってこない', async () => {
    const root = mkdtempSync(join(tmpdir(), 'almanote-ren-'))
    const phone = join(root, 'phone'), pc = join(root, 'pc'), state = join(root, 'state')
    mkdirSync(phone); mkdirSync(pc)
    writeFileSync(join(pc, '無題-20261230-120000.md'), '# 無題-20261230-120000\n\n[2026年](2026.md)\n\n本の話\n')
    ;(await merge(phone, pc, state))()
    rmSync(join(pc, '無題-20261230-120000.md'))
    writeFileSync(join(pc, '本.md'), '# 本\n\n[2026年](2026.md)\n\n本の話\n\n続き\n')
    ;(await merge(phone, pc, state))()
    for (const d of [pc, phone]) {
      expect(existsSync(join(d, '無題-20261230-120000.md'))).toBe(false)
      expect(readFileSync(join(d, '本.md'), 'utf8')).toContain('続き')
    }
    rmSync(root, { recursive: true })
  })
})

describe('目次の着き先', () => {
  const day = ['# 目次', '', '- [1](#1) 前', '- [2](#2) 後', '', '# ジャーナル', '', '----', '', '<a id="1"></a>', 'あ', '', '<a id="2"></a>', 'い', '', '----', '', 'う', '', '<a id="3"></a>', 'え']
  it('30行の目印ではなく、話の一番上', () => {
    expect(ops.tocPlace(day, 2, '後')).toBe(17)
    expect(ops.tocPlace(day, 1, '前')).toBe(10)
    expect(ops.tocPlace(day, 2, '2026-12-19(2)')).toBeUndefined()
  })
  it('目次に入れても、別の話の題を書き換えない', () => {
    const one = ['# 目次', '', '- [2](#2) 後', '', '# ジャーナル', '', '----', '', '<a id="1"></a>', 'あ', '', '<a id="2"></a>', 'い', '', '----', '', 'う']
    const e = ops.addToc(one, 9, '前')!
    expect(e.lines.filter((l) => l.startsWith('- ['))).toEqual(['- [1](#1) 前', '- [2](#2) 後'])
    expect(ops.tocPlace(e.lines, 1, '前')).toBe(e.lines.indexOf('あ'))
  })
})
