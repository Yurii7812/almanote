// almanote の小さい版（スマホ）の画面。日のジャーナルは吹き出し、ほかは文章（閲覧／編集）。Vim 版の動きを、アイコンにしたもの
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands'
import { EditorState, StateEffect, StateField, type Range } from '@codemirror/state'
import { Decoration, EditorView, keymap, WidgetType, type DecorationSet } from '@codemirror/view'
import * as dates from '../core/dates.ts'
import * as journal from '../core/journal.ts'
import * as doc from '../core/doc.ts'
import type { Files } from '../core/host.ts'
import * as stamp from '../core/stamp.ts'
import { Store } from '../core/store.ts'
import { filled, toLines, toText } from '../core/text.ts'
import { inner } from './files.ts'
import { svg, type Name } from './icons.ts'
import * as ops from './ops.ts'

declare const Native: {
  list(): string
  read(name: string): string | null
  write(name: string, text: string, was: string | null): boolean
  attach(kind: 'camera' | 'file'): void
  open(file: string): void
  rename(from: string, to: string): boolean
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
/** アイコンのボタン。label は読み上げ用で、画面には出さない */
const button = (icon: Name | { text: string }, label: string, f: () => void, cls = '') => {
  const b = el('button', cls) as HTMLButtonElement
  b.append(typeof icon === 'string' ? svg(icon) : icon.text)
  b.setAttribute('aria-label', label)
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
/** 日は吹き出し（chat）か文章（page）。ほかは文章 */
let chat = true
/** 文章を直しているか */
let editing = false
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
  if (n !== name) { editing = false; chat = true; context = undefined }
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
  layout()
  renderChat(true)
  if (at !== undefined) spot(at)
  await upper()
}
/** 外（USB で合わせた後など）で変わっていたら、見ている所を動かさずに入れ直す */
async function reread() {
  await save()
  if (dirty || await store.read(name) === base) return
  const was = row(), line = lines()[was]
  const scroll = view.scrollDOM.scrollTop, top = $('#chat').scrollTop
  const bottom = atBottom()
  const t = await store.read(name)
  base = t
  entries = stamp.parse(t === null ? await fresh(name) : toLines(t))
  const l = await children(name, stamp.texts(entries))
  // カーソルは、同じ文の行へ
  const same = l.map((x, i) => (x === line ? i : -1)).filter((i) => i >= 0).sort((a, b) => Math.abs(a - was) - Math.abs(b - was))[0]
  show(l.at(-1) !== '' ? [...l, ''] : l)
  goto(same ?? l.length - 1)
  view.scrollDOM.scrollTop = scroll
  renderChat(bottom)
  if (!bottom) $('#chat').scrollTop = top
  shown = ''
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
      renderChat()
    } catch (e) {
      dirty = true
      say(`保存できません: ${(e as Error).message}`)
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
class Link extends WidgetType {
  constructor(readonly text: string, readonly to: string) { super() }
  eq(o: Link) { return o.text === this.text && o.to === this.to }
  toDOM() {
    const a = el('span', 'cm-link', this.text)
    a.dataset.to = this.to
    return a
  }
  ignoreEvent() { return false }
}
const hide = Decoration.replace({})
function decorate(s: EditorState): DecorationSet {
  const out: Range<Decoration>[] = []
  const all = s.doc.toString().split('\n')
  const { yaml } = doc.head(all)
  const at = doc.parse(all).journal ?? -1
  for (let n = 1; n <= s.doc.lines; n++) {
    const line = s.doc.line(n), t = line.text
    // YAML と目印は見せない
    if (n <= yaml || doc.isMark(t)) { out.push(Decoration.line({ class: 'cm-hidden' }).range(line.from)); continue }
    if (t.startsWith('#')) out.push(Decoration.line({ class: 'cm-head' }).range(line.from))
    if (doc.isRule(t)) out.push(Decoration.line({ class: 'cm-rule' }).range(line.from))
    const it = at < 0 || n - 1 < at ? doc.item(t) : undefined
    if (it) {
      const a = line.from + it.ind.length + 2
      out.push(hide.range(a, line.from + t.length - it.text.length))
      if (it.text) out.push(Decoration.mark({ class: 'cm-link', attributes: { 'data-to': `${name}.md#${it.id}` } }).range(line.from + t.length - it.text.length, line.to))
      continue
    }
    for (const m of t.matchAll(/(!?)\[([^\]]*)\]\(([^)]*)\)/g)) {
      const from = line.from + m.index, file = /^attachments\/(.+)$/.exec(m[3])?.[1]
      const image = m[1] && file
      out.push(Decoration.replace({ widget: image ? new Images(file) : new Link(m[2] || m[3], m[3]) }).range(from, from + m[0].length))
    }
  }
  return Decoration.set(out, true)
}
const refresh = StateEffect.define<null>()
const deco = StateField.define<DecorationSet>({
  create: decorate,
  update: (d, tr) => (tr.docChanged || tr.effects.some((e) => e.is(refresh)) ? decorate(tr.state) : d),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((v) => v.state.field(f).update({ filter: (_a, _b, x) => !!x.spec.widget })) ],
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
    EditorView.editable.of(editing),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) touched()
      if (u.selectionSet && editing) void upper()
    }),
    EditorView.domEventHandlers({
      // 直している時も、リンクは押せば飛ぶ。長く押すと名前を直す
      click(e) {
        const a = (e.target as HTMLElement).closest<HTMLElement>('.cm-link')
        if (!a) return false
        e.preventDefault()
        void follow(a.dataset.to!)
        return true
      },
      contextmenu(e, v) {
        const a = (e.target as HTMLElement).closest<HTMLElement>('.cm-link')
        if (!a || !editing) return false
        e.preventDefault()
        rename(v.posAtDOM(a))
        return true
      },
    }),
  ],
})
let view: EditorView

// ---------------------------------------------------------------- 上の段（週から上：下の段の中身）
/** 上の段に出している下の段。選んでいなければ、カーソルか今日のある見出し */
let context: string | undefined
function sectionAt(): string | undefined {
  const s = doc.sections(lines())
  if (editing) return ([...s].reverse().find((x) => x.at <= row()) ?? s[0])?.name
  if (context && s.some((x) => x.name === context)) return context
  let t: string | undefined = dates.today()
  while (t && !s.some((x) => x.name === t)) t = dates.parent(t)
  return t ?? s.at(-1)?.name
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
  const all = doc.sections(lines()).map((x) => x.name), i = all.indexOf(child)
  const turn = (d: number) => { const to = all[i + d]; if (to) { context = to; const s = doc.sections(lines()).find((x) => x.name === to)!; if (editing) goto(s.at); void upper() } }
  const bar = el('div', 'open')
  bar.append(button('back', '前', () => turn(-1)), button({ text: dates.title(child) }, '開く', () => void jump(child), 'name'), button('next', '次', () => turn(1)))
  box.append(bar)
  if (t === null) return
  const l = stamp.texts(stamp.parse(toLines(t)))
  const d = doc.parse(l)
  for (const it of d.items) {
    const r = el('div', 'item')
    const b = el('span', 'cm-link', `${it.ind}- ${it.text}`)
    b.onclick = () => void follow(`${child}.md#${it.id}`)
    r.append(b, button('down', '貼る', () => {
      const s = doc.sections(lines()).find((x) => x.name === child)!
      apply(ops.insertLink(lines(), editing && sectionAt() === child ? row() : s.end - 1, `[${it.text}](${child}.md#${it.id})`, kind!))
    }))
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
  if (m[2]) { const at = doc.target(lines(), m[2]); if (at >= 0) { goto(at); spot(at) } }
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
const inChat = () => chat && dates.kind(name) === 'day'
/** 今の形に合わせて、出す物を切り替える */
function layout() {
  title()
  const day = dates.kind(name) === 'day'
  $('#chat').hidden = !inChat()
  $('#dock').hidden = !inChat()
  $('#editor').hidden = inChat()
  $('#bar').hidden = inChat() || !editing
  $('#menu').hidden = true
  $('#pop').hidden = true
  const side = $<HTMLButtonElement>('#side'), pen = $<HTMLButtonElement>('#pen')
  side.hidden = !day
  side.replaceChildren(svg(chat ? 'list' : 'chat'))
  pen.hidden = inChat()
  pen.replaceChildren(svg(editing ? 'eye' : 'edit'))
  $<HTMLButtonElement>('#back').style.visibility = trail.length ? '' : 'hidden'
}
function setEditing(on: boolean) {
  const at = row(), scroll = view.scrollDOM.scrollTop
  editing = on
  loading = true
  view.setState(state(view.state.doc.toString()))
  loading = false
  goto(at)
  view.scrollDOM.scrollTop = scroll
  layout()
  shown = ''
  void upper()
  if (on) view.focus()
  else void save()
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
function ask(label: string, value: string, buttons: [Name, (v: string) => void][]) {
  const d = $<HTMLDialogElement>('#ask')
  const i = el('input') as HTMLInputElement
  i.value = value
  i.setAttribute('aria-label', label)
  const row_ = el('div', 'row')
  row_.append(button('close', 'やめる', () => d.close()))
  for (const [icon, f] of [...buttons].reverse()) row_.append(button(icon, label, () => { d.close(); f(i.value.trim()) }))
  d.replaceChildren(i, row_)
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
      if (k === 'day' || k === 'note') for (const it of [...d.items].reverse()) add({ label: n.slice(5), text: it.text, id: it.id, title: it.text })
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
  let toc = keep(`tab-${mode}`) === 'toc'
  const input = el('input') as HTMLInputElement
  input.setAttribute('aria-label', mode === 'gs' ? '探す' : 'リンクする所を探す')
  const tabs = el('div', 'row'), list = el('div', 'list')
  const a = button('text', mode === 'gs' ? '本文' : '区切り', () => pick(false)), b = button('list', '目次', () => pick(true))
  tabs.append(a, b, el('span', 'grow'), button('close', '閉じる', () => d.close()))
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
      await jump(f.name, f.row)
      return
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
        if (f.name === here.name) await reread()
      }
    }
    const link = `[${f.title ?? `${f.name}(${f.id})`}](${f.name}.md#${f.id})`
    if (inChat()) type(link)
    else apply(ops.insertLink(lines(), here.row, link, dates.kind(name)!))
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
  }
  input.oninput = render
  input.value = ''
  d.replaceChildren(tabs, input, list)
  d.showModal()
  pick(toc)
}

// ---------------------------------------------------------------- 吹き出し
/** 書いている途中の相手（返信・直す） */
let pending: { reply?: journal.Bubble; edit?: journal.Bubble; day: string } | undefined
/** 移動した先の行。指で動かしたら忘れる */
let focus: number | undefined
const box = () => $<HTMLTextAreaElement>('#text')
const atBottom = () => { const c = $('#chat'); return c.scrollHeight - c.scrollTop - c.clientHeight < 60 }
function type(text: string) {
  const t = box()
  t.setRangeText(text, t.selectionStart, t.selectionEnd, 'end')
  grow()
  t.focus()
}
function grow() {
  const t = box()
  t.style.height = 'auto'
  t.style.height = `${Math.min(160, t.scrollHeight)}px`
  keep('draft', t.value)
}
/** 吹き出しの中の1行。リンクと画像は押せる */
function inline(line: string, row: number): HTMLElement {
  const d = el('div', 'bline')
  let at = 0
  for (const m of line.matchAll(/(!?)\[([^\]]*)\]\(([^)]*)\)|https?:\/\/[^\s)]+/g)) {
    d.append(line.slice(at, m.index))
    at = m.index + m[0].length
    const to = m[3] ?? m[0], file = /^attachments\/(.+)$/.exec(to)?.[1]
    if (m[1] && file) {
      const i = new Images(file).toDOM()
      i.onclick = (e) => { e.stopPropagation(); Native.open(file) }
      d.append(i)
    } else {
      const a = el('span', 'cm-link', m[2] || to)
      a.onclick = (e) => { e.stopPropagation(); void follow(to) }
      const col = m.index + 1
      a.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); rename(view.state.doc.line(row + 1).from + col) }
      d.append(a)
    }
  }
  d.append(line.slice(at) || (at ? '' : ' '))
  return d
}
function renderChat(bottom = atBottom()) {
  const list = $('#chat')
  if (!inChat()) return
  $('#pop').hidden = true
  const l = stamp.texts(entries), top = list.scrollTop
  const items = doc.parse(l).items
  /** 目次に入っている話の題（行の番号 → 題） */
  const heads = new Map<number, string>()
  for (const it of items) {
    const at = l.findIndex((x) => doc.markId(x) === it.id)
    if (at >= 0) heads.set(at, it.text)
  }
  const out: HTMLElement[] = []
  let from = l.indexOf(doc.JOURNAL)
  for (const b of journal.bubbles(entries)) {
    for (const [at, t] of heads) {
      if (at <= from || at >= b.to) continue
      const h = el('div', 'topic')
      h.append(svg('list', 14), t)
      h.onclick = () => { chat = false; layout() }
      out.push(h)
    }
    from = b.to - 1
    if (b.kind === 'rule') { const r = el('hr', 'sep'); r.dataset.from = String(b.from); out.push(r); continue }
    const d = el('div', 'bubble')
    d.dataset.from = String(b.from)
    b.lines.forEach((line, i) => {
      const x = inline(line, b.at[i])
      if (i === 0 && b.quote) x.className = 'quote'
      d.append(x)
    })
    if (b.time) d.append(el('time', '', b.time.slice(11, 16)))
    d.onclick = () => actions(d, b)
    out.push(d)
  }
  list.replaceChildren(...out)
  list.scrollTop = bottom ? list.scrollHeight : top
}
/** 行のある吹き出しを見える所へ。ジャーナルより上の行なら、文章で見せる */
function spot(at: number) {
  if (dates.kind(name) !== 'day') return
  const j = lines().indexOf(doc.JOURNAL)
  if (j < 0 || at <= j) { chat = false; layout(); goto(at); return }
  if (!chat) { chat = true; if (editing) setEditing(false); layout(); renderChat() }
  const all = [...document.querySelectorAll<HTMLElement>('#chat [data-from]')]
  const to = [...all].reverse().find((x) => +x.dataset.from! <= at) ?? all[0]
  if (!to) return
  to.scrollIntoView({ block: 'start' })
  to.classList.add('lit')
  setTimeout(() => to.classList.remove('lit'), 900)
}
/** 吹き出しを押した時の、小さいアイコン */
function actions(d: HTMLElement, b: journal.Bubble) {
  const pop = $('#pop')
  if (!pop.hidden && pop.dataset.from === String(b.from)) { pop.hidden = true; return }
  const close = (f: () => void) => () => { pop.hidden = true; f() }
  pop.replaceChildren(
    button('reply', '返信', close(() => wait({ reply: b, day: name }))),
    button('tocadd', '目次に入れる', close(() => contents(b, true))),
    button('tochead', '書き出しで目次に', close(() => contents(b, false))),
    button('edit', '直す', close(() => wait({ edit: b, day: name }))),
  )
  pop.dataset.from = String(b.from)
  pop.hidden = false
  const r = d.getBoundingClientRect(), top = $('#chat').getBoundingClientRect().top
  pop.style.top = `${Math.max(top, r.top - pop.offsetHeight - 4)}px`
}
/** 返信・直すを始める／やめる */
function wait(p?: typeof pending) {
  const was = pending
  pending = p
  const chip = $('#chip')
  chip.hidden = !p
  if (p) {
    const b = (p.reply ?? p.edit)!
    chip.replaceChildren(svg(p.reply ? 'reply' : 'edit', 16), el('span', '', readable(b.lines.join(' '))), button('close', 'やめる', () => wait()))
    if (p.edit) box().value = b.lines.join('\n')
    box().focus()
  } else if (was?.edit) box().value = ''
  grow()
}
async function send() {
  const text = box().value
  const p = pending
  if (!text.trim() && !p?.edit) return
  try {
    if (p?.edit) {
      await store.editDay(p.day, (e) => { const b = journal.find(e, p.edit!); if (!b) throw new Error('元の文が変わっています'); return journal.replaceBubble(e, b, text) })
    } else {
      let body = text
      if (p?.reply) {
        // 相手に目印が無ければ付けて、リンクを上に置く
        let id: number | undefined
        await store.editDay(p.day, (e) => journal.withLines(e, (l) => {
          const b = journal.find(e, p.reply!)
          if (!b) throw new Error('元の文が変わっています')
          const r = ops.blockAt(l, b.from)
          id = r.id
          return r.lines.length === l.length ? l : r.lines
        }))
        body = `[${p.day}(${id})](${p.day}.md#${id})\n${text}`
      }
      const day = p?.reply ? dates.today() : name
      await store.editDay(day, (e) => journal.append(e, body, dates.stampNow()))
      if (day !== name) await jump(day)
    }
  } catch (e) { return say((e as Error).message) }
  box().value = ''
  wait()
  await reread()
  if (!p?.edit) $('#chat').scrollTop = $('#chat').scrollHeight
}
/** ga / gA */
function contents(b: journal.Bubble, named: boolean) {
  const day = name
  const add = async (title?: string) => {
    let changed: [number, string, string][] = []
    await store.editDay(day, (e) => journal.withLines(e, (l) => {
      const now = journal.find(e, b)
      const r = now && ops.addToc(l, now.from, title)
      if (!r) return l
      const before = ops.titles(l)
      changed = [...ops.titles(r.lines)].flatMap(([id, t]) => (before.has(id) && before.get(id) !== t ? [[id, before.get(id)!, t] as [number, string, string]] : []))
      return r.lines
    }))
    if (changed.length) await quotes(day, changed)
    await reread()
  }
  if (!named) return void add()
  const l = lines(), t = ops.topicAt(l, b.from)
  if (!t) return
  const marks = new Set(l.slice(t.from, t.to).map((x) => doc.markId(x)))
  ask('目次の題', doc.parse(l).items.find((x) => marks.has(x.id))?.text ?? '', [['done', (v) => void add(v || undefined)]])
}
/** ← [ ]/{ } → */
function mover() {
  let untoc = keep('braces') === '1'
  const mode = button({ text: '' }, '移り方', () => { untoc = !untoc; keep('braces', untoc ? '1' : '0'); label() }, 'mode')
  const label = () => { mode.textContent = untoc ? '{ }' : '[ ]' }
  label()
  const move = (dir: 1 | -1) => {
    const list = $('#chat'), top = list.getBoundingClientRect().top
    const seen = [...list.querySelectorAll<HTMLElement>('[data-from]')].find((x) => x.getBoundingClientRect().bottom > top + 8)
    const here = focus ?? (atBottom() && dir < 0 ? Infinity : +(seen?.dataset.from ?? 0))
    const to = ops.move(lines(), here, dir, untoc)
    if (to === here || to === Infinity) return
    focus = to
    spot(to)
  }
  $('#move').append(button('back', '前の話', () => move(-1)), mode, button('next', '次の話', () => move(1)))
  $('#chat').addEventListener('touchstart', () => { focus = undefined; $('#pop').hidden = true }, { passive: true })
}

// ---------------------------------------------------------------- ボタン
function rename(pos = view.state.selection.main.head) {
  const line = view.state.doc.lineAt(pos), at = line.number - 1, l = lines()
  // 名前をつけたファイルの「# 名前」は、ファイルの名前
  if (dates.kind(name) === 'note' && at === doc.head(l).yaml && line.text.startsWith('# ')) return renameNote(name)
  const j = doc.parse(l).journal
  const it = j !== undefined && at < j ? doc.item(line.text) : undefined
  if (it) return ask('目次の題', it.text, [['done', (v) => { if (v) apply({ lines: lines().with(at, doc.itemLine(it.id, it.ind, v)), row: at }) }]])
  const col = pos - line.from
  const links = [...line.text.matchAll(/(?<!!)\[([^\]]*)\]\(([^)]*)\)/g)]
  const m = links.find((x) => col >= x.index && col <= x.index + x[0].length) ?? links[0]
  if (!m) return
  const label = () => ask('リンクの名前', ops.untitled(m[1]) ? '' : m[1], [['done', (v) => {
    if (!v || /[[\]]/.test(v)) return
    if (lines()[at] !== line.text) return say('中身が変わりました')
    apply({ lines: lines().with(at, line.text.slice(0, m.index) + `[${v}](${m[2]})` + line.text.slice(m.index + m[0].length)), row: at })
  }]])
  const to = /^([^#]*)\.md(?:#r?\d+)?$/.exec(m[2])?.[1]
  if (!to || to === name || dates.kind(to) !== 'note') return label()
  // gn で作った場所のリンクは、ファイルの名前
  void store.read(to).then((t) => (t !== null && ops.madeHere(l, name, at, to, toLines(t)) ? renameNote(to) : label()))
}
function renameNote(old: string) {
  ask('ファイルの名前', ops.untitled(old) ? '' : old, [['done', (v) => void (async () => {
    const n = v.replace(/\.md$/, '').trim()
    if (!n || n === old) return
    if (dates.kind(n) !== 'note') return say('この名前は使えません')
    await save()
    if (!Native.rename(old, n)) return say('名前を変えられません')
    for (const f of await store.names()) {
      const t = await store.read(f)
      if (t === null) continue
      const u = ops.renamed(t.split('\n'), old, n, f === n).join('\n')
      if (u !== t) await store.save(f, t, u)
    }
    for (const x of trail) if (x.name === old) x.name = n
    if (name === old) { name = n; base = null }
    const t = await store.read(name)
    base = t
    entries = stamp.parse(t === null ? await fresh(name) : toLines(t))
    show(await children(name, stamp.texts(entries)))
    layout()
    renderChat()
    shown = ''
    await upper()
  })()]])
}
/** gn：名前を聞かずに作って、リンクを入れる。作ったファイルの上には、作った所へのリンク */
async function note() {
  const t = new Date(), z = (x: number) => String(x).padStart(2, '0')
  const stem = `無題-${dates.today(t).replaceAll('-', '')}-${z(t.getHours())}${z(t.getMinutes())}${z(t.getSeconds())}`
  let n = stem
  for (let i = 2; await store.read(n) !== null; i++) n = `${stem}-${i}`
  const link = `[${n}](${n}.md)`, from = name, kind = dates.kind(name)!
  let back = `[${kind === 'note' ? name : dates.label(name)}](${name}.md)`
  if (kind === 'day') back = `[${name}](${name}.md)`
  /** 日では、入れた行のブロックに目印を付けて、そこを指す */
  const mark = (l: string[]) => {
    const at = l.lastIndexOf(link), j = doc.parse(l).journal
    if (j === undefined || at < j) return l
    const r = ops.blockAt(l, at)
    if (r.id !== undefined) back = `[${from}(${r.id})](${from}.md#${r.id})`
    return r.lines
  }
  if (inChat()) {
    await store.editDay(from, (e) => journal.withLines(journal.append(e, link, dates.stampNow()), mark))
  } else {
    const e = ops.insertLink(lines(), row(), link, kind)
    const l = kind === 'day' ? mark(e.lines) : e.lines
    apply({ lines: l, row: l.lastIndexOf(link) < 0 ? e.row : l.lastIndexOf(link) })
  }
  await store.save(n, null, `# ${n}\n\n${back}\n\n`)
  await reread()
  if (inChat()) $('#chat').scrollTop = $('#chat').scrollHeight
}
/** 直している画面の ga / gA */
function pageContents(named: boolean) {
  const kind = dates.kind(name)
  if (kind !== 'day' && kind !== 'note') return
  const view_ = () => (kind === 'note' ? ops.ensureBody(lines(), row()) : { lines: lines(), row: row() })
  const add = (title?: string) => { const v = view_(), e = ops.addToc(v.lines, v.row, title); if (e) apply(e) }
  const v = view_(), j = doc.parse(v.lines).journal, t = ops.topicAt(v.lines, v.row)
  if (j === undefined || v.row <= j || !t) return say('本文の中で使います')
  if (!named) return add()
  const marks = new Set(v.lines.slice(t.from, t.to).map((x) => doc.markId(x)))
  ask('目次の題', doc.parse(v.lines).items.find((x) => marks.has(x.id))?.text ?? '', [['done', (x) => add(x || undefined)]])
}
/** 添付が置けた（Java から呼ばれる）。吹き出しでは、そのまま1つの吹き出しになる */
function attached(file: string) {
  const image = /\.(jpe?g|png|gif|webp|heic|bmp)$/i.test(file)
  const text = image ? `![](attachments/${file})` : `[${file.replace(/[[\]]/g, '_')}](attachments/${file})`
  if (!inChat()) return apply(ops.insertLink(lines(), row(), text, dates.kind(name)!))
  void store.editDay(name, (e) => journal.append(e, text, dates.stampNow())).then(async () => { await reread(); $('#chat').scrollTop = $('#chat').scrollHeight })
}
function buttons() {
  // ＋ を押すと、上に広がる
  const menu = $('#menu')
  const item = (icon: Name, label: string, f: () => void) => button(icon, label, () => { menu.hidden = true; f() })
  menu.append(
    item('camera', '写真', () => Native.attach('camera')), item('clip', 'ファイル', () => Native.attach('file')),
    item('rule', '区切り', () => void store.editDay(name, journal.rule).then(reread)), item('link', 'リンク', () => void search('gr')),
    item('note', '名前ファイル', () => void note()),
  )
  $('#plus').append(svg('plus'))
  $('#plus').onclick = () => { menu.hidden = !menu.hidden }
  $('#send').append(svg('send'))
  $('#send').addEventListener('mousedown', (e) => e.preventDefault())
  $('#send').onclick = () => void send()
  box().value = keep('draft') ?? ''
  box().oninput = grow
  // 直している時の、下のアイコン
  $('#bar').append(
    button('link', 'リンク', () => void search('gr')), button('note', '名前ファイル', () => void note()),
    button('tocadd', '目次に入れる', () => pageContents(true)), button('tochead', '書き出しで目次に', () => pageContents(false)),
    button('camera', '写真', () => Native.attach('camera')), button('clip', 'ファイル', () => Native.attach('file')),
    button('edit', '名前を直す', () => rename()),
    button('undo', '戻す', () => { undo(view) }), button('redo', 'やり直す', () => { redo(view) }),
  )
  mover()
}

async function start() {
  view = new EditorView({ parent: $('#editor'), state: state('') })
  const set = (id: string, icon: Name, f: () => void) => { $(id).append(svg(icon)); $(id).onclick = f }
  set('#back', 'left', () => void back())
  set('#prev', 'back', () => void step(-1))
  set('#next', 'next', () => void step(1))
  set('#find', 'search', () => void search('gs'))
  $('#side').onclick = () => { chat = !chat; editing = false; setEditing(false); renderChat(true) }
  $('#pen').onclick = () => setEditing(!editing)
  $('#title').onclick = () => void jump(dates.today())
  for (const b of document.querySelectorAll<HTMLButtonElement>('#levels button')) b.onclick = () => void level(b.dataset.kind as dates.Kind)
  buttons()
  await load(dates.today())
  // 離れる時は保存、戻った時と開いている間は、外で変わっていたら読み直す
  document.addEventListener('visibilitychange', () => { if (document.hidden) void save(); else void reread() })
  setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]') && !view.composing) void reread() }, 3000)
}

declare global { interface Window { lite: unknown } }
window.lite = {
  attached,
  reload: () => void reread(),
  /** 端末の「戻る」。戻る所が無ければ false */
  back(): boolean {
    const d = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (d) { d.close(); return true }
    for (const id of ['#menu', '#pop']) if (!$(id).hidden) { $(id).hidden = true; return true }
    if (pending) { wait(); return true }
    if (editing) { setEditing(false); return true }
    if (!trail.length) { void save(); return false }
    void back()
    return true
  },
}
void start()
