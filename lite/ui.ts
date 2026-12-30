// almanote の小さい版（スマホ）の画面。Vim 版の動きを、ボタンにしたもの
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { EditorState, StateEffect, StateField, type Range } from '@codemirror/state'
import { Decoration, EditorView, keymap, WidgetType, type DecorationSet } from '@codemirror/view'
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import type { Files } from '../core/host.ts'
import * as stamp from '../core/stamp.ts'
import { Store } from '../core/store.ts'
import { filled, toLines, toText } from '../core/text.ts'
import { inner } from './files.ts'
import * as ops from './ops.ts'

declare const Native: {
  list(): string
  read(name: string): string | null
  write(name: string, text: string, was: string | null): boolean
  attach(kind: 'camera' | 'file'): void
  open(file: string): void
}

const files: Files = {
  async list() { return JSON.parse(Native.list()) as string[] },
  async read(n) { return Native.read(n) ?? null },
  async write(n, t, was) { return Native.write(n, t, was) },
  onChange() {},
}
const store = new Store(inner(files))
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
const el = (tag: string, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}
const button = (text: string, f: () => void, cls = '') => {
  const b = el('button', cls, text) as HTMLButtonElement
  // 押してもキーボードを閉じない
  b.addEventListener('mousedown', (e) => e.preventDefault())
  b.onclick = f
  return b
}
const keep = (k: string, v?: string) => (v === undefined ? localStorage.getItem(k) : (localStorage.setItem(k, v), v))
let toastTimer = 0
function say(s: string) {
  const t = $('#toast')
  t.textContent = s
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { t.hidden = true }, 2500)
}

// ---------------------------------------------------------------- 今のファイル
let name = dates.today()
/** 最後にファイルと同じだった中身（無ければ null） */
let base: string | null = null
let entries: stamp.Entry[] = []
let dirty = false
let loading = false
let saveTimer = 0
let queue: Promise<unknown> = Promise.resolve()

const lines = () => view.state.doc.toString().split('\n')
const row = () => view.state.doc.lineAt(view.state.selection.main.head).number - 1

async function fresh(n: string): Promise<string[]> {
  const kind = dates.kind(n)!
  if (kind === 'day') return doc.newDay(n)
  if (kind === 'note') return [`# ${n}`, '']
  return doc.ensureHead([''], n, dates.now())
}
/** 週から上は、下にあるものの見出しを揃える */
async function children(n: string, l: string[]): Promise<string[]> {
  const kind = dates.kind(n)
  if (kind === 'day' || kind === 'note') return l
  const seen = new Set<string>()
  for (let c of await store.names()) for (let p = dates.parent(c); p; c = p, p = dates.parent(c)) if (p === n) seen.add(c)
  return [...seen].sort().reduce((a, c) => doc.addSection(a, c, dates.label(c)), l)
}

function show(l: string[], at?: number) {
  loading = true
  view.setState(state(l.join('\n')))
  loading = false
  if (at !== undefined) goto(at)
}
function goto(r: number, col?: number) {
  const line = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, r + 1)))
  view.dispatch({ selection: { anchor: col === undefined ? line.to : line.from + col }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) })
}
/** 画面の中身を、行の並びに置き換える。カーソルは row へ */
function apply(e: ops.Edit) {
  const old = view.state.doc.toString(), next = e.lines.join('\n')
  if (next !== old) {
    let a = 0, b = 0
    while (a < old.length && old[a] === next[a]) a++
    while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++
    view.dispatch({ changes: { from: a, to: old.length - b, insert: next.slice(a, next.length - b) } })
  }
  goto(e.row)
  void save()
}

async function load(n: string, at?: number) {
  await save()
  name = n
  const text = await store.read(n)
  base = text
  const l = text === null ? await fresh(n) : toLines(text)
  entries = stamp.parse(l)
  const full = await children(n, stamp.texts(entries))
  dirty = false
  // 何も書いていない日は、下の段の見出しが増えただけでは作らない
  show(full.length && full[full.length - 1] !== '' ? [...full, ''] : full, at)
  if (at === undefined) goto(view.state.doc.lines - 1)
  if (text !== null && full.join('\n') !== stamp.texts(entries).join('\n')) dirty = true
  title()
  await upper()
}

function save(): Promise<unknown> {
  clearTimeout(saveTimer)
  queue = queue.then(async () => {
    if (!dirty) return
    dirty = false
    const n = name, was = base
    const l = lines()
    while (l.length > 1 && !l[l.length - 1] && !l[l.length - 2]) l.pop()
    if (l.length > 1 && !l[l.length - 1]) l.pop()
    const old = entries
    const next = stamp.update(old, l, dates.stampNow())
    const text = toText(stamp.join(next))
    if (text === was) return
    try {
      const c = await store.save(n, was, text)
      const before = ops.titles(stamp.texts(old)), after = ops.titles(l)
      const changed = [...after].flatMap(([id, t]) => (before.has(id) && before.get(id) !== t ? [[id, before.get(id)!, t] as [number, string, string]] : []))
      if (changed.length) await quotes(n, changed)
      if (name !== n) return
      base = c.after
      entries = stamp.parse(toLines(c.after))
      // 合わせた中身が画面と違う時は、入れ直す
      if (c.after !== text && !dirty) show(stamp.texts(entries), row())
    } catch (e) {
      dirty = true
      say(`保存できませんでした: ${(e as Error).message}`)
    }
  })
  return queue
}
async function quotes(n: string, changed: [number, string, string][]) {
  for (const f of await store.names()) {
    if (f === n) continue
    const t = await store.read(f)
    if (t === null) continue
    const u = ops.follow(t, n, changed)
    if (u !== t) await store.save(f, t, u)
  }
}
const touched = () => {
  if (loading) return
  dirty = true
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void save(), 700)
}

// ---------------------------------------------------------------- 見た目
class Images extends WidgetType {
  constructor(readonly file: string) { super() }
  eq(o: Images) { return o.file === this.file }
  toDOM() {
    const i = el('img', 'cm-img') as HTMLImageElement
    i.src = `/attachments/${encodeURIComponent(this.file)}`
    i.onclick = () => Native.open(this.file)
    return i
  }
}
const hide = Decoration.replace({})
function decorate(s: EditorState): DecorationSet {
  const out: Range<Decoration>[] = []
  const all = s.doc.toString().split('\n')
  const { yaml } = doc.head(all)
  const cur = s.doc.lineAt(s.selection.main.head).number
  const journal = all.indexOf(doc.JOURNAL)
  for (let n = 1; n <= s.doc.lines; n++) {
    const line = s.doc.line(n), t = line.text
    // YAML と目印は見せない
    if (n <= yaml || doc.isMark(t)) { if (n !== cur) out.push(Decoration.line({ class: 'cm-hidden' }).range(line.from)); continue }
    if (t.startsWith('#')) out.push(Decoration.line({ class: 'cm-head' }).range(line.from))
    if (doc.isRule(t)) out.push(Decoration.line({ class: 'cm-rule' }).range(line.from))
    const it = journal < 0 || n - 1 < journal ? doc.item(t) : undefined
    if (it) {
      const a = line.from + it.ind.length + 2
      out.push(hide.range(a, line.from + t.length - it.text.length))
      if (it.text) out.push(Decoration.mark({ class: 'cm-link', attributes: { 'data-to': `${name}.md#${it.id}` } }).range(line.from + t.length - it.text.length, line.to))
      continue
    }
    for (const m of t.matchAll(/(!?)\[([^\]]*)\]\(([^)]*)\)/g)) {
      const from = line.from + m.index, to = from + m[0].length, file = /^attachments\/(.+)$/.exec(m[3])?.[1]
      if (m[1] && file) out.push(Decoration.widget({ widget: new Images(file), side: 1 }).range(line.to))
      // カーソルのある行は、書いたままを見せる
      if (n === cur || !m[2]) continue
      const a = from + m[1].length + 1, b = a + m[2].length
      out.push(hide.range(from, a), hide.range(b, to))
      out.push(Decoration.mark({ class: 'cm-link', attributes: { 'data-to': m[3] } }).range(a, b))
    }
  }
  return Decoration.set(out, true)
}
const refresh = StateEffect.define<null>()
const deco = StateField.define<DecorationSet>({
  create: decorate,
  update: (d, tr) => (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(refresh)) ? decorate(tr.state) : d),
  provide: (f) => EditorView.decorations.from(f),
})

/** 見えない行（YAML・目印）は、ひとかたまりとして飛び越える。知らないうちに中を直さない */
const skip = EditorView.atomicRanges.of((v) => {
  const out: Range<Decoration>[] = []
  const all = v.state.doc.toString().split('\n'), { yaml } = doc.head(all)
  all.forEach((t, i) => {
    if (i >= yaml && !doc.isMark(t)) return
    const line = v.state.doc.line(i + 1)
    if (line.to < v.state.doc.length) out.push(hide.range(line.from, line.to + 1))
  })
  return Decoration.set(out, true)
})
const state = (text: string) => EditorState.create({
  doc: text,
  extensions: [
    history(), keymap.of([...defaultKeymap, ...historyKeymap]), EditorView.lineWrapping, deco, skip,
    EditorView.updateListener.of((u) => {
      if (u.docChanged) touched()
      if (u.selectionSet) void upper()
    }),
    EditorView.domEventHandlers({
      click(e, v) {
        const a = (e.target as HTMLElement).closest<HTMLElement>('.cm-link')
        if (!a) return false
        // 直している行のリンクは、開かない
        const at = v.posAtDOM(a)
        if (v.hasFocus && v.state.doc.lineAt(at).number === v.state.doc.lineAt(v.state.selection.main.head).number) return false
        e.preventDefault()
        void follow(a.dataset.to!)
        return true
      },
    }),
  ],
})
let view: EditorView

// ---------------------------------------------------------------- 上の段（週から上：下の段の中身）
/** カーソルのある見出しの名前 */
function sectionAt(): string | undefined {
  const r = row()
  const s = doc.sections(lines())
  return ([...s].reverse().find((x) => x.at <= r) ?? s[0])?.name
}
let shown = ''
async function upper() {
  const box = $('#upper'), kind = dates.kind(name)
  const child = kind === 'day' || kind === 'note' ? undefined : sectionAt()
  box.hidden = !child
  const key = child ? `${name} ${child}` : ''
  if (key === shown) return
  shown = key
  box.replaceChildren()
  if (!child) return
  const t = await store.read(child)
  if (shown !== key) return
  box.append(button(`${dates.title(child)} を開く`, () => void jump(child), 'open'))
  if (t === null) return
  const l = stamp.texts(stamp.parse(toLines(t)))
  const d = doc.parse(l)
  for (const it of d.items) {
    const r = el('div', 'item')
    const b = el('span', 'cm-link', `${it.ind}- ${it.text}`)
    b.onclick = () => void follow(`${child}.md#${it.id}`)
    r.append(b, button('貼る', () => apply(ops.insertLink(lines(), row(), `[${it.text}](${child}.md#${it.id})`, kind!))))
    box.append(r)
  }
  for (const s of l.slice(d.journal === undefined ? doc.head(l).last : d.journal + 1)) if (!doc.isMark(s)) box.append(el('div', 'line', readable(s) || ' '))
}

// ---------------------------------------------------------------- 移動
const trail: { name: string; row: number }[] = []
const leave = () => { trail.push({ name, row: row() }); if (trail.length > 100) trail.shift() }
async function jump(n: string, at?: number) { leave(); await load(n, at) }
async function follow(to: string) {
  if (/^https?:/.test(to)) return Native.open(to)
  const file = /^attachments\/(.+)$/.exec(to)
  if (file) return Native.open(file[1])
  const m = /^(?:(.+)\.md)?(?:#(r?\d+))?$/.exec(to)
  if (!m) return
  const n = m[1] ?? name
  const t = await store.read(n)
  if (t === null && m[1]) return say(`${n} がありません`)
  leave()
  await load(n)
  if (m[2]) { const at = doc.target(lines(), m[2]); if (at >= 0) goto(at) }
}
async function back(): Promise<void> {
  const p = trail.pop()
  if (p) await load(p.name, p.row)
}
function title() {
  const k = dates.kind(name)
  $('#title').textContent = k === 'note' ? name : k === 'day' ? dates.title(name) : k === 'week' ? `${+name.slice(5, 7)}月 ${dates.label(name)}` : dates.title(name)
  for (const b of document.querySelectorAll<HTMLButtonElement>('#levels button')) b.classList.toggle('on', b.dataset.kind === k)
}
/** 日・週・月・年の切り替え。今見ている所の、上か下へ */
async function level(kind: dates.Kind) {
  let n = name
  if (dates.kind(n) === 'note') n = dates.today()
  const rank = { day: 0, week: 1, month: 2, year: 3, index: 4, note: 0 }
  // 下りる時は、カーソルの見出しか、今日へ向かう
  while (rank[dates.kind(n)!] > rank[kind]) {
    const inside = sectionAt()
    let t: string = dates.today()
    while (dates.parent(t) && dates.parent(t) !== n) t = dates.parent(t)!
    const kid: string | undefined = n === name && inside ? inside : dates.parent(t) === n ? t : (await store.names()).find((c) => dates.parent(c) === n)
    if (!kid) return say('下にまだ何もありません')
    n = kid
  }
  while (rank[dates.kind(n)!] < rank[kind]) n = dates.parent(n)!
  if (n !== name) await jump(n)
}
async function step(dir: 1 | -1) {
  const k = dates.kind(name)!
  if (k === 'note') return
  if (k === 'day') {
    const d = new Date(`${name}T12:00:00`)
    d.setDate(d.getDate() + dir)
    return jump(dates.today(d))
  }
  const all = new Set([name])
  const t = dates.today()
  all.add(k === 'week' ? dates.parent(t)! : k === 'month' ? t.slice(0, 7) : t.slice(0, 4))
  for (let c of await store.names()) for (let x: string | undefined = c; x; x = dates.parent(x)) if (dates.kind(x) === k) all.add(x)
  const l = [...all].sort(), to = l[l.indexOf(name) + dir]
  if (to) await jump(to)
}

// ---------------------------------------------------------------- 聞く
function ask(label: string, value: string, buttons: [string, (v: string) => void][]) {
  const d = $<HTMLDialogElement>('#ask')
  const i = el('input') as HTMLInputElement
  i.value = value
  const row_ = el('div', 'row')
  for (const [t, f] of buttons) row_.append(button(t, () => { d.close(); f(i.value.trim()) }))
  row_.append(button('やめる', () => d.close()))
  d.replaceChildren(el('p', '', label), i, row_)
  i.onkeydown = (e) => { if (e.key === 'Enter') { d.close(); buttons[0][1](i.value.trim()) } }
  d.showModal()
  i.focus()
}

// ---------------------------------------------------------------- 探す（gs）・リンク（gr）
interface Found { name: string; label: string; text: string; low: string; row?: number; id?: number; title?: string }
async function all(): Promise<[string, string[]][]> {
  const out: [string, string[]][] = []
  for (const n of await store.names()) {
    const t = await store.read(n)
    if (t !== null) out.push([n, stamp.texts(stamp.parse(toLines(t)))])
  }
  return out
}
const readable = (l: string) => l.replace(/<a id="r?\d+"><\/a>/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
function found(kind: 'line' | 'block' | 'toc', files_: [string, string[]][]): Found[] {
  const out: Found[] = []
  for (const [n, l] of files_) {
    const d = doc.parse(l), k = dates.kind(n)
    const add = (f: Omit<Found, 'name' | 'low'>) => out.push({ name: n, low: f.text.toLowerCase(), ...f })
    if (kind === 'toc') {
      if (k === 'day') for (const it of [...d.items].reverse()) add({ label: n.slice(5), text: it.text, id: it.id, title: it.text })
    } else if (kind === 'block') {
      if (k !== 'day' || d.journal === undefined) continue
      const marked = doc.ensureMarks(l, doc.BLOCK)
      for (const b of doc.blocks(marked).reverse()) {
        const text = marked.slice(b.from, b.to).filter((x) => filled(x) && !doc.isMark(x) && !doc.isRule(x)).map(readable).join(' / ')
        if (text) add({ label: `${n.slice(5)}(${b.id})`, text, id: b.id })
      }
    } else {
      for (let i = l.length - 1; i >= doc.head(l).yaml; i--) {
        if (!filled(l[i]) || doc.isMark(l[i]) || doc.isRule(l[i]) || l[i] === doc.TOC || l[i] === doc.JOURNAL) continue
        const it = d.journal !== undefined && i < d.journal ? doc.item(l[i]) : undefined
        add({ label: k === 'day' ? n.slice(5) : n, text: it ? it.text : readable(l[i]), row: i })
      }
    }
  }
  return out
}
async function search(mode: 'gs' | 'gr') {
  await save()
  const d = $<HTMLDialogElement>('#search'), here = { name, row: row() }
  const files_ = await all()
  const other = mode === 'gs' ? '本文' : '区切り'
  let toc = keep(`tab-${mode}`) === 'toc'
  const input = el('input') as HTMLInputElement
  input.placeholder = mode === 'gs' ? '探す' : 'リンクする所を探す'
  const tabs = el('div', 'row'), list = el('div', 'list')
  const a = button(other, () => pick(false)), b = button('目次', () => pick(true))
  tabs.append(a, b, button('閉じる', () => d.close()))
  let items: Found[] = []
  function pick(t: boolean) {
    toc = t
    keep(`tab-${mode}`, t ? 'toc' : 'text')
    a.classList.toggle('on', !t)
    b.classList.toggle('on', t)
    items = found(t ? 'toc' : mode === 'gs' ? 'line' : 'block', files_)
    render()
  }
  async function choose(f: Found) {
    keep('query', input.value)
    d.close()
    if (mode === 'gs') {
      if (f.id !== undefined) return follow(`${f.name}.md#${f.id}`)
      return jump(f.name, f.row)
    }
    const [, l] = files_.find((x) => x[0] === f.name)!
    // 相手の日に、まだ目印が無ければ付ける
    if (!toc) {
      const marked = doc.ensureMarks(l, doc.BLOCK, f.id)
      if (marked.length !== l.length) {
        const t = (await store.read(f.name))!
        const e = stamp.parse(toLines(t))
        let k = 0
        await store.save(f.name, t, toText(stamp.join(marked.map((x) => (k < e.length && e[k].t === x ? e[k++] : { t: x })))))
        if (f.name === here.name) await load(here.name, here.row)
      }
    }
    apply(ops.insertLink(lines(), here.row, `[${f.title ?? `${f.name}(${f.id})`}](${f.name}.md#${f.id})`, dates.kind(name)!))
  }
  function render() {
    const words = input.value.toLowerCase().split(/[\s　]+/).filter(Boolean)
    const hits = items.filter((f) => words.every((w) => f.low.includes(w)))
    list.replaceChildren(...hits.slice(0, 200).map((f) => {
      const r = el('div', 'hit')
      r.append(el('small', '', f.label), el('span', '', f.text.slice(0, 200)))
      r.onclick = () => void choose(f)
      return r
    }))
    if (!hits.length) list.append(el('p', '', '見つかりません'))
  }
  input.oninput = render
  input.value = ''
  d.replaceChildren(tabs, input, list)
  d.showModal()
  pick(toc)
}

// ---------------------------------------------------------------- ボタン
function toBlock() {
  const t = ops.topicAt(lines(), row())
  if (dates.kind(name) === 'day' && !t) return say('ジャーナルにまだ何も書いてありません')
  return t
}
function replyHere() {
  const k = dates.kind(name)!
  let l = lines(), link: string
  if (k === 'day') {
    if (!toBlock()) return
    const b = ops.blockAt(l, row())
    if (b.id === undefined) return
    l = b.lines
    link = `[${name}(${b.id})](${name}.md#${b.id})`
  } else link = `[${dates.label(name)}](${name}.md)`
  const today = dates.today()
  if (name === today) return apply(ops.reply(l, link))
  apply({ lines: l, row: row() }) // 相手に付けた目印を残す
  void (async () => {
    await jump(today)
    apply(ops.reply(lines(), link))
    view.focus()
  })()
}
function contents(named: boolean) {
  if (dates.kind(name) !== 'day') return say('目次は、日のファイルで使います')
  const at = row(), t = toBlock()
  if (!t) return
  if (!named) { const e = ops.addToc(lines(), at); return e && apply(e) }
  const marks = new Set(lines().slice(t.from, t.to).map((x) => doc.markId(x)))
  const had = doc.parse(lines()).items.find((x) => marks.has(x.id))?.text
  ask('目次の題', had ?? '', [
    ['入れる', (v) => { const e = ops.addToc(lines(), at, v || undefined); if (e) apply(e) }],
    ['書き出しのまま', () => { const e = ops.addToc(lines(), at); if (e) apply(e) }],
  ])
}
function rename() {
  const at = row(), l = lines(), line = l[at] ?? ''
  const it = at < l.indexOf(doc.JOURNAL) ? doc.item(line) : undefined
  if (it) return ask('目次の題', it.text, [['直す', (v) => { if (v) apply({ lines: l.with(at, doc.itemLine(it.id, it.ind, v)), row: at }) }]])
  const col = view.state.selection.main.head - view.state.doc.line(at + 1).from
  const links = [...line.matchAll(/(?<!!)\[([^\]]*)\]\(([^)]*)\)/g)]
  const m = links.find((x) => col >= x.index && col <= x.index + x[0].length) ?? links[0]
  if (!m) return say('この行にリンクがありません')
  ask('リンクの名前', m[1], [['直す', (v) => {
    if (!v || /[[\]]/.test(v)) return
    apply({ lines: l.with(at, line.slice(0, m.index) + `[${v}](${m[2]})` + line.slice(m.index + m[0].length)), row: at })
  }]])
}
function note() {
  ask('ファイルの名前', '', [['作ってリンク', (v) => void (async () => {
    const n = v.replace(/\.md$/, '')
    if (!n) return
    if (dates.kind(n) !== 'note') return say('この名前は使えません')
    if (await store.read(n) === null) await store.save(n, null, `# ${n}\n\n`)
    apply(ops.insertLink(lines(), row(), `[${n}](${n}.md)`, dates.kind(name)!))
  })()]])
}
/** 添付が置けた（Java から呼ばれる） */
function attached(file: string) {
  const image = /\.(jpe?g|png|gif|webp|heic|bmp)$/i.test(file)
  const text = image ? `![](attachments/${file})` : `[${file.replace(/[[\]]/g, '_')}](attachments/${file})`
  apply(ops.insertLink(lines(), row(), text, dates.kind(name)!))
}

function toolbar() {
  const bar = $('#bar')
  let untoc = keep('braces') === '1'
  const mode = button('', () => { untoc = !untoc; keep('braces', untoc ? '1' : '0'); label() }, 'mode')
  const label = () => { mode.textContent = untoc ? '{ }' : '[ ]' }
  label()
  const move = (dir: 1 | -1) => {
    const to = ops.move(lines(), row(), dir, untoc)
    if (to === row()) return say(dir > 0 ? 'この先はありません' : 'この前はありません')
    goto(to)
  }
  bar.append(
    button('←', () => move(-1)), mode, button('→', () => move(1)),
    button('区切り', () => { apply(ops.insertRule(lines(), row())); view.focus() }),
    button('返信', replyHere), button('目次に', () => contents(true)), button('書き出しで目次', () => contents(false)),
    button('リンク', () => void search('gr')), button('写真', () => Native.attach('camera')), button('ファイル', () => Native.attach('file')),
    button('名前変更', rename), button('名前ファイル', note),
  )
}

async function start() {
  view = new EditorView({ parent: $('#editor'), state: state('') })
  $('#prev').onclick = () => void step(-1)
  $('#next').onclick = () => void step(1)
  $('#find').onclick = () => void search('gs')
  $('#back').onclick = () => void back()
  $('#title').onclick = () => void jump(dates.today())
  for (const b of document.querySelectorAll<HTMLButtonElement>('#levels button')) b.onclick = () => void level(b.dataset.kind as dates.Kind)
  toolbar()
  await load(dates.today())
  document.addEventListener('visibilitychange', () => {
    // 離れる時は保存、戻った時は（USB で合わせた後など）読み直す
    if (document.hidden) void save()
    else void save().then(async () => { if (await store.read(name) !== base) { shown = ''; await load(name, row()) } })
  })
}

declare global { interface Window { lite: unknown } }
window.lite = {
  attached,
  reload: () => void save().then(async () => { shown = ''; await load(name, row()) }),
  /** 端末の「戻る」。戻る所が無ければ false */
  back(): boolean {
    const d = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (d) { d.close(); return true }
    if (!trail.length) { void save(); return false }
    void back()
    return true
  },
}
void start()
