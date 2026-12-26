// 同期。docs/SYNC.md の「試すこと」。本物の PC の受け口（暗号・ファイル）に、スマホの側をつなぐ
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import * as doc from '../core/doc.ts'
import * as J from '../core/journal.ts'
import type { Manual } from '../core/host.ts'
import { Store } from '../core/store.ts'
import { hash, Sync, type Keep, type Side } from '../core/sync.ts'
import { toLines, toText } from '../core/text.ts'
import { Client, Key, pairText, random, readPair, Server, toB64, type Desk } from '../core/wire.ts'
import { Vault } from '../desktop/files.ts'
import * as stamp from '../core/stamp.ts'

const D = '2026-12-24', W = '2026-12-w4'
class Cut extends Error {}
/** 置き場所1つと、その中で書く人 */
class Place {
  dir = mkdtempSync(join(tmpdir(), 'alma-sync-'))
  vault = new Vault(this.dir)
  store = new Store(this.vault)
  man: Partial<Record<Manual, string>> = {}
  side: Side = {
    hashes: () => this.vault.hashes(), read: (n) => this.vault.read(n), attachments: () => this.vault.attachments(),
    attachRead: (n, f) => this.vault.attachRead(n, f), attachWrite: (n, f, d, l, w) => this.vault.attachWrite(n, f, d, l, w),
    manual: async (m) => this.man[m] ?? null, saveManual: async (m, t) => { if (t === null) delete this.man[m]; else this.man[m] = t },
  }
  send(text: string, at: string, day = D, size = 30) { return this.store.editDay(day, (e) => J.marked(J.append(e, text, `${day}T${at}`), size)) }
  text(n = D) { const p = join(this.dir, `${n}.md`); return existsSync(p) ? readFileSync(p, 'utf8') : '' }
  all() { return Object.fromEntries(readdirSync(this.dir).filter((f) => f.endsWith('.md')).sort().map((f) => [f, readFileSync(join(this.dir, f), 'utf8')])) }
  attach(n: string, b: string) { mkdirSync(join(this.dir, 'attachments'), { recursive: true }); writeFileSync(join(this.dir, 'attachments', n), b) }
  file(n: string) { return readFileSync(join(this.dir, 'attachments', n), 'utf8') }
}
async function pair() {
  const pc = new Place(), ph = new Place(), mem = new Map<string, string>()
  const key = await Key.of(toB64(random(32)))
  let left = Infinity, during: (() => Promise<unknown>) | undefined
  const tick = () => { if (left-- <= 0) throw new Cut() }
  const desk: Desk = { ...pc.side, write: async (n, t, was) => { const now = await pc.vault.read(n); return (now === null ? null : await hash(now)) === was && pc.vault.write(n, t, now) } }
  const server = new Server(key, () => desk, 'pc', async () => {})
  // 行きで切れる・帰りで切れる、の両方
  const post = async (b: Uint8Array) => { tick(); await during?.(); const a = await server.answer(b); tick(); if (!a) throw new Error('返事が無い'); return a }
  const keep: Keep = { read: async (k) => mem.get(k) ?? null, write: async (k, t) => { tick(); if (t === null) mem.delete(k); else mem.set(k, t) } }
  const sync = async () => { const c = new Client(key, post, 'ph'); await c.hello(); return new Sync(ph.store, ph.side, keep).run(c) }
  return { pc, ph, key, server, sync, cut: (n: number) => { left = n }, meanwhile: (f?: () => Promise<unknown>) => { during = f } }
}
const said = (t: string) => J.bubbles(stamp.parse(toLines(t))).flatMap((b) => (b.kind === 'bubble' ? [b.lines.join('/')] : ['---']))

test('離れて書いた5つが時刻の順に並ぶ。2回目は何も変わらない。日をまたいでも', async () => {
  const { pc, ph, sync } = await pair()
  await ph.send('ス1', '09:00:00'); await ph.send('ス2', '11:00:00'); await ph.send('ス3', '13:00:00')
  await pc.send('P1', '10:00:00'); await pc.send('P2', '12:00:00')
  await ph.send('次の日', '00:10:00', '2026-12-25')
  await sync()
  expect(said(pc.text())).toEqual(['ス1', 'P1', 'ス2', 'P2', 'ス3'])
  expect(ph.all()).toEqual(pc.all())
  expect(pc.text(W)).toContain('# [12-25](2026-12-25.md)')
  const was = pc.all()
  expect(await sync()).toBe(false)
  expect(pc.all()).toEqual(was)
})

test('番号と添付がぶつかっても、リンクは正しい所へ飛び、中身は入れ替わらない', async () => {
  const { pc, ph, sync } = await pair()
  await pc.send('最初', '08:00:00'); await sync()
  const eight = (c: string) => Array.from({ length: 8 }, (_, i) => `${c}${i}`).join('\n')
  await pc.send(eight('P'), '10:00:00', D, 3)
  await ph.send(eight('S'), '11:00:00', D, 3)
  const id = doc.blocks(toLines(ph.text())).at(-1)!.id
  const at = (t: string, i: string) => { const l = stamp.texts(stamp.parse(toLines(t))); return l[doc.target(l, i)] }
  const word = at(ph.text(), String(id))
  await ph.store.editUpper(W, (l) => doc.setSection(l, D, [`- [${D}(${id})](${D}.md#${id})`]))
  pc.attach('写真.png', 'PC の写真'); ph.attach('写真.png', 'スマホの写真'); ph.attach('大.bin', 'x'.repeat(1_300_000))
  await pc.send('![](attachments/写真.png)', '12:00:00'); await ph.send('![](attachments/写真.png)', '12:30:00')
  await sync()
  expect(ph.all()).toEqual(pc.all())
  const to = /\(2026-12-24\.md#(\d+)\)/.exec(pc.text(W))![1]
  expect(at(pc.text(), to)).toBe(word)
  const ids = doc.blocks(toLines(pc.text())).map((m) => m.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const x of [pc, ph]) { expect(x.file('写真.png')).toBe('PC の写真'); expect(x.file('写真-2.png')).toBe('スマホの写真'); expect(x.file('大.bin').length).toBe(1_300_000) }
  expect(pc.text()).toContain('![](attachments/写真-2.png)')
  expect(await sync()).toBe(false)
})

test('網の画像：片方で直せば新しいほうに、両方で直せば両方残る', async () => {
  const { pc, ph, sync, cut } = await pair(), N = 'web-2026-12-24.png'
  pc.attach(N, '一'); await pc.send(`[web:雨](attachments/${N})`, '09:00:00'); await sync()
  expect(ph.file(N)).toBe('一')
  const both = (t: string) => { for (const x of [pc, ph]) { expect(x.file(N)).toBe(t); expect(readdirSync(join(x.dir, 'attachments')).sort()).toEqual([N]) } }
  ph.attach(N, 'スマホで直した'); await sync(); both('スマホで直した')
  pc.attach(N, 'PC で直した'); await sync(); both('PC で直した')
  // 送っている途中で切れても、古いほうで上書きしない
  for (let k = 1; k < 16; k++) { ph.attach(N, `直し${k}`); cut(k); await sync().catch((e) => { if (!(e instanceof Cut)) throw e }); cut(Infinity); await sync(); both(`直し${k}`) }
  expect(await sync()).toBe(false)
  pc.attach(N, 'PC の'); ph.attach(N, 'スマホの'); await sync(); await sync()
  for (const x of [pc, ph]) { expect(x.file(N)).toBe('PC の'); expect(x.file('web-2026-12-24-2.png')).toBe('スマホの'); expect(x.text()).toContain(`[web:雨](attachments/${N}) [web](attachments/web-2026-12-24-2.png)`) }
  expect(ph.all()).toEqual(pc.all()); expect(await sync()).toBe(false)
  // 離れて別々に作った網
  const M = 'web-2026-12-25.png'
  pc.attach(M, 'P'); await pc.send(`[web:P](attachments/${M})`, '10:00:00'); ph.attach(M, 'S'); await ph.send(`[web:S](attachments/${M})`, '11:00:00'); await sync(); await sync()
  expect(pc.text()).toContain(`[web:P](attachments/${M})`); expect(pc.text()).toContain('[web:S](attachments/web-2026-12-25-2.png)'); expect(ph.file('web-2026-12-25-2.png')).toBe('S')
  expect(ph.all()).toEqual(pc.all()); expect(await sync()).toBe(false)
})

test('マニュアルも合う。知らない鍵・送り直しには何も返さない。QR が読める', async () => {
  const { pc, ph, sync, server, key } = await pair()
  pc.man.toc = '一文で\n'; ph.man.writing = '改行する\n'
  await sync()
  expect(ph.man).toEqual(pc.man)
  delete pc.man.toc
  await sync()
  expect(ph.man).toEqual({ writing: '改行する\n' })
  const seen: Uint8Array[] = []
  const c = new Client(key, async (b) => { seen.push(b); return (await server.answer(b))! }, 'x')
  await c.hello(); await c.read(D)
  expect(await server.answer(seen[1])).toBeUndefined()
  expect(await server.answer(await (await Key.of(toB64(random(32)))).seal('q', { op: 'hello' }))).toBeUndefined()
  await expect(c.read('../secret')).rejects.toThrow()
  await expect(c.attachRead('../../x', 0)).rejects.toThrow()
  await expect(c.attachWrite('.hidden', 0, new Uint8Array(1), true)).rejects.toThrow()
  const p = { key: toB64(random(32)), port: 4000, at: ['192.168.0.2', '10.0.0.3'], name: '机の PC' }
  expect(readPair(pairText(p))).toEqual(p)
  expect(readPair('https://example.com')).toBeUndefined()
})

test('どこで切れても、同時に書いても、でたらめに編集しても、足した行は残り、最後は同じ中身', async () => {
  let seed = +(process.env.SEED ?? 11), n = 0
  const rnd = (k: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * k) }
  const clock = () => `${String(8 + rnd(12)).padStart(2, '0')}:${String(rnd(60)).padStart(2, '0')}:00`
  for (let round = 0; round < +(process.env.ROUNDS ?? 40); round++) {
    const { pc, ph, sync, cut, meanwhile } = await pair()
    const added: string[] = []
    const act = async (p: Place) => {
      const day = `2026-12-2${4 + rnd(2)}`, k = rnd(6), w = `言葉${++n}。`
      added.push(w)
      if (k < 3) await p.send(rnd(3) ? w : `${w}\n続き\n\n別の文`, clock(), day, 4)
      else if (k === 3) await p.store.editDay(day, (e) => { const l = stamp.texts(e); return stamp.update(e, doc.setToc(l, [...doc.parse(l).items, { id: doc.blocks(l).at(-1)?.id ?? 1, ind: '', text: w }]), `${day}T${clock()}`) })
      else if (k === 4 && p.text(day)) await p.store.editUpper(W, (l) => doc.setSection(l, day, [...doc.sectionBody(l, day), `- ${w}`]))
      else await p.store.editDay(day, (e) => J.append(J.rule(e), w, `${day}T${clock()}`))
    }
    for (let i = 0; i < 6; i++) {
      for (let j = rnd(4); j > 0; j--) await act(rnd(2) ? pc : ph)
      cut(rnd(3) ? Infinity : rnd(30))
      meanwhile(rnd(3) ? undefined : async () => { if (!rnd(5)) await act(rnd(2) ? pc : ph) })
      try { await sync() } catch (e) { if (!(e instanceof Cut)) throw e }
    }
    cut(Infinity); meanwhile()
    await sync(); await sync()
    expect(ph.all()).toEqual(pc.all())
    expect(await sync()).toBe(false)
    const all = Object.values(pc.all()).join('\n')
    for (const w of added) if (!all.includes(w)) throw new Error(`round ${round}: ${w} が消えた`)
    for (const [f, t] of Object.entries(pc.all())) {
      expect(t).toBe(toText(toLines(t)))
      const ids = [...t.matchAll(/<a id="(r?\d+)">/g)].map((m) => m[1])
      expect(new Set(ids).size, `${round} ${f} の番号`).toBe(ids.length)
    }
    // 同じ言葉が二重になっていないか（目次と週は同じ行を1つにするので、ここでは全部）
    const twice = added.filter((w) => all.split(w).length > 2)
    if (twice.length) throw new Error(`round ${round}: 二重 ${twice.join()}`)
  }
}, 300000)
