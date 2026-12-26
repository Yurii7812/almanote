// 網（webbing）を書く。書く・つなぐ・動かす・選ぶ・色・線は、webbing アプリ（src/renderer/canvas.ts）と同じ動き。
// 違うのは、横から押すと元の所へのリンク付きで入ることと、今日の md に残ること
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import * as J from '../core/journal.ts'
import { plain, searchFile, terms } from '../core/search.ts'
import * as stamp from '../core/stamp.ts'
import { hashOf } from '../core/sync.ts'
import { filled, toLines } from '../core/text.ts'
import { KINDS, kindPreview, type LinkKind } from '../core/edge.ts'
import { gap, placeAround, segHitsRect } from '../core/place.ts'
import { embed, empty, extract, lineColor, NEW_KINDS, refLabel, swapLine, webLine, wires, type Line, type Net, type Rect, type Word } from '../core/web.ts'
import type { App, Place, View } from './app.ts'
import { fill, h, icon } from './dom.ts'
import { backButton, choice, iconButton, layers, near, steps, tools } from './head.ts'
import { name as shown, t } from './lang.ts'

const DRAFT = 'web-draft'
const FAMILY = "'Noto Sans JP', 'Noto Sans CJK JP', 'Hiragino Sans', 'Yu Gothic UI', sans-serif", FONT = `15px ${FAMILY}`
const WIDE = 470, ROW = 22.5
const pen = document.createElement('canvas').getContext('2d')!
/** 画面にも画像にも同じ形で出すように、折り返しは自分で決める。長い文（折り返す文）は左寄せ */
function shape(text: string): { rows: string[]; long: boolean; w: number; h: number } {
  pen.font = FONT
  const rows: string[] = []
  let long = false
  for (const l of text.split('\n')) {
    let now = ''
    for (const x of l.match(/[\x21-\x7e]{1,20}|[\s\S][ぁぃぅぇぉっゃゅょァィゥェォッャュョー、。！？」』）]*/gu) ?? []) {
      if (now && pen.measureText(now + x).width > WIDE) { rows.push(now); now = x.trimStart(); long = true } else now += x
    }
    rows.push(now)
  }
  return { rows, long, w: Math.ceil(Math.max(...rows.map((r) => pen.measureText(r).width), 10)) + 10, h: Math.ceil(rows.length * ROW) + 6 }
}
const rect = (w: Word): Rect => { const s = shape(w.text); return { x: w.x, y: w.y, w: s.w, h: s.h } }
/** 画像に使う色（webbing の明るいほうと同じ）。0 は灰 */
const INK = ['#8f8f8a', '#c4443a', '#c9761b', '#9a8a00', '#2f8a3e', '#0f8a8a', '#2f6fdb', '#7a4fd0', '#c0408a']
const COLORS = INK.map((_, i) => i)

async function picture(n: Net): Promise<Uint8Array> {
  const all = n.words.map(rect), x0 = Math.min(...all.map((r) => r.x)) - 40, y0 = Math.min(...all.map((r) => r.y)) - 40
  const w = Math.max(...all.map((r) => r.x + r.w)) + 40 - x0, H = Math.max(...all.map((r) => r.y + r.h)) + 40 - y0
  const c = document.createElement('canvas'), k = Math.min(2, 8000 / Math.max(w, H))
  c.width = Math.ceil(w * k); c.height = Math.ceil(H * k)
  const g = c.getContext('2d')!
  g.scale(k, k)
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, H)
  g.translate(-x0, -y0)
  const at = new Map(n.words.map((x, i) => [x.id, all[i]]))
  g.textBaseline = 'middle'
  wires(n.lines, at).forEach((x, i) => {
    if (!x) return
    const l = n.lines[i], k = KINDS[l[2]]
    g.strokeStyle = g.fillStyle = INK[lineColor(l)]; g.lineWidth = k === 'thick' ? 4 : k === 'arrow' || k === 'double' ? 1.8 : 1.5
    g.setLineDash(k === 'dashed' ? [6, 5] : [])
    g.stroke(new Path2D(x.d)); g.setLineDash([])
    g.fill(new Path2D(x.ends.fill)); g.lineWidth = 2; g.stroke(new Path2D(x.ends.stroke))
    if (l[4]) { const s = shape(l[4]), X = (x.a.x + x.b.x) / 2, Y = (x.a.y + x.b.y) / 2; g.fillStyle = '#e6e6e2'; g.beginPath(); g.roundRect(X - s.w / 2, Y - s.h / 2, s.w, s.h, 4); g.fill(); g.fillStyle = '#1f1f1f'; g.font = FONT; g.textAlign = 'center'; g.fillText(l[4], X, Y) }
  })
  n.words.forEach((x, i) => {
    const r = all[i], s = shape(x.text)
    if (x.fill) { g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 4); g.globalAlpha = 0.28; g.fillStyle = INK[x.fill]; g.fill(); g.globalAlpha = 1 }
    if (x.ref) { g.fillStyle = '#3f9f5f'; g.fillRect(r.x - 10, r.y + 2, 3, r.h - 4) }
    g.fillStyle = '#1f1f1f'; g.font = FONT; g.textAlign = s.long ? 'left' : 'center'
    s.rows.forEach((l, j) => g.fillText(l, s.long ? r.x + 5 : r.x + r.w / 2, r.y + 3 + ROW * (j + 0.5)))
  })
  // toBlob は、ほかが忙しいと何秒も待たされる。閉じる時に間に合うように、その場で作る
  return embed(Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]), (x) => x.charCodeAt(0)), n)
}
/** 今ある網の画像。was は、開いた時の中身のハッシュ */
interface Old { file: string; was: string }
/** 画像を書き換え、md の1行も直す（新しい網なら、画像を置いて今日の一番下に足す）。
 * 開いている間にほかで直されていたら、書き換えずに、別の網として両方残す */
async function keep(app: App, n: Net, old: Old | undefined, day: string): Promise<Old> {
  const png = await picture(n), was = await hashOf(png)
  const same = !!old && await app.host.replace(old.file, png, old.was).catch(() => false), file = same ? old!.file : await app.host.attach(`web-${dates.today()}.png`, png), line = webLine(n, file)
  let found = false
  if (same) for (const f of await app.store.names()) {
    if (!(await app.store.read(f))?.includes(`](attachments/${file})`)) continue
    found = true
    const swap = (x: string) => swapLine(x, file, line)
    if (dates.kind(f) === 'day') await app.store.editDay(f, (e) => (e.some((x) => swap(x.t) !== x.t) ? e.map((x) => ({ ...x, t: swap(x.t) })) : e))
    else await app.store.editUpper(f, (l) => (l.some((x) => swap(x) !== x) ? l.map(swap) : l))
  }
  if (!found) await app.store.editDay(day, (e) => J.append(e, line, dates.stampNow()))
  app.sync?.soon() // 画像だけが変わった時も
  return { file, was }
}
/** 書いている途中で切れた網を、ファイルに入れる */
export async function rescue(app: App): Promise<void> {
  const d = app.state[DRAFT]
  if (!d) return
  const { net, old, day } = JSON.parse(d) as { net: Net; old?: Old; day: string }
  if (!empty(net)) await keep(app, net, old, day)
  app.remember(DRAFT, '')
}

const NAMES: Record<LinkKind, () => string> = { line: () => t('通常の線'), arrow: () => t('矢印'), double: () => t('両矢印'), dashed: () => t('点線'), part: () => t('部分・全体'), thick: () => t('太線'), oppose: () => t('対立') }
/** 網の中でコピーしたもの。mark は一緒に外へ出した文 */
let clip: { net: Net; mark: string } | undefined
/** 横に出すもの1つ。ref は元の所 */
interface Group { ref: string; rows: string[] }
type Kind = 'toc' | 'journal'
const marked = async (app: App, name: string) => J.marked(await app.store.entries(name) ?? [], app.settings.lines)
async function groups(app: App, name: string, k: Kind, deep = true): Promise<Group[]> {
  const words = (l: string[]) => l.flatMap((x) => { const p = doc.isRule(x) ? undefined : plain(x)?.trim(); return filled(p) ? [p!] : [] })
  if (dates.kind(name) === 'day') {
    if (await app.store.read(name) === null) return []
    const l = stamp.texts(await marked(app, name))
    if (k === 'journal') return doc.blocks(l).map((b) => ({ ref: `${name}#${b.id}`, rows: words(l.slice(b.from, b.to)) })).filter((g) => g.rows.length)
    const out: Group[] = []
    for (const x of doc.parse(l).items) { const ref = `${name}#${x.id}`; if (out.at(-1)?.ref !== ref) out.push({ ref, rows: [] }); out.at(-1)!.rows.push(x.text) }
    return out
  }
  const l = await app.store.lines(name) ?? [], out: Group[] = []
  for (const s of doc.sections(l)) {
    const rows = words(doc.sectionBody(l, s.name)), day = dates.kind(s.name) === 'day'
    if (rows.length && (k === 'toc' || !deep)) out.push({ ref: s.name, rows })
    if (deep && (day || k === 'journal')) out.push(...await groups(app, s.name, day ? k : 'toc', false))
  }
  return out
}

export async function webView(app: App, p: Extract<Place, { v: 'web' }>): Promise<View> {
  await rescue(app)
  const day = app.writing
  let net: Net = { title: '', words: [], lines: [] }, old: Old | undefined
  if (p.file) {
    const png = await app.host.attachment(p.file).catch(() => undefined), had = png && await extract(png).catch(() => undefined)
    if (png && had) old = { file: p.file, was: await hashOf(png) }
    // 網のデータが無い画像は、いつもの開き方で
    if (!had) { await app.host.openAttachment(p.file); queueMicrotask(() => void app.leave()) } else net = had
  }
  const copy = (n: Net): Net => structuredClone(n)
  let base = JSON.stringify(net), id = Math.max(0, ...net.words.map((w) => w.id + 1))
  const undo: Net[] = [], redo: Net[] = []
  /** 選んでいる言葉と線（線は「から>まで」） */
  let sel = new Set<number>(), wire = new Set<string>()
  const key = (l: Line) => `${l[0]}>${l[1]}`
  const choose = (w: Iterable<number> = [], l: Iterable<string> = []) => { sel = new Set(w); wire = new Set(l); draw() }
  /** 指で使う時のボタン */
  let mode: 'select' | 'link' | undefined
  let ed: { area: HTMLTextAreaElement; word?: number; from?: number; x: number; y: number } | undefined
  let X = 0, Y = 0, Z = 1

  const board = h('main', { class: 'web-board', tabindex: -1 }), sheet = h('div', { class: 'web-sheet' })
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const title = h('input', { class: 'web-title', placeholder: t('見出し'), 'aria-label': t('見出し') })
  title.value = net.title
  board.append(sheet)
  const word = (i?: number) => net.words.find((w) => w.id === i)
  const look = () => { sheet.style.transform = `translate(${X}px, ${Y}px) scale(${Z})` }

  // ---- 変える ----
  /** 打っている途中の字も入れた、今の網 */
  const now = (): Net => {
    const n = copy(net)
    if (ed) { const w = n.words.find((x) => x.id === ed!.word); if (w) w.text = ed.area.value; else if (filled(ed.area.value)) { n.words.push({ id, x: ed.x, y: ed.y, text: ed.area.value }); if (ed.from !== undefined) n.lines.push([ed.from, id, 0, 0, '']) } }
    return n
  }
  const note = () => { const n = now(), s = JSON.stringify(n); app.remember(DRAFT, s === base ? '' : JSON.stringify({ net: n, old, day })) }
  const change = (f: () => void) => { undo.push(copy(net)); if (undo.length > 200) undo.shift(); redo.length = 0; f(); note(); draw() }
  const turn = (from: Net[], to: Net[]) => { finish(); const n = from.pop(); if (!n) return; to.push(copy(net)); net = n; title.value = net.title; note(); choose([...sel].filter((x) => word(x))) }
  const add = (text: string, at: { x: number; y: number }, from?: number, ref?: string): number => {
    const me = id++
    change(() => { net.words.push({ id: me, ...at, text, ref }); if (from !== undefined && word(from)) net.lines.push([from, me, 0, 0, '']) })
    return me
  }
  const remove = () => {
    const w = sel, l = wire
    if (!w.size && !l.size) return
    sel = new Set(); wire = new Set()
    change(() => { net.words = net.words.filter((x) => !w.has(x.id)); net.lines = net.lines.filter((x) => !w.has(x[0]) && !w.has(x[1]) && !l.has(key(x))) })
  }
  const between = (a: number, b: number) => net.lines.find((l) => (l[0] === a && l[1] === b) || (l[0] === b && l[1] === a))
  /** もうつながっていれば、外す */
  const join = (a: number, b: number) => change(() => { const l = between(a, b); if (l) net.lines.splice(net.lines.indexOf(l), 1); else net.lines.push([a, b, 0, 0, '']) })
  const chosen = () => net.lines.filter((l) => wire.has(key(l)))
  const flip = () => { const l = chosen(); change(() => { for (const x of l) x.splice(0, 2, x[1], x[0]); wire = new Set(l.map(key)) }) }
  const paintWords = (c: number) => { const w = sel; change(() => { for (const x of net.words) if (w.has(x.id)) x.fill = c || undefined }) }

  // ---- 置く所 ----
  const boxes = (...but: (number | undefined)[]) => net.words.filter((w) => !but.includes(w.id)).map(rect)
  /** 線も、小さな箱の並びとしてよける */
  const along = (but?: number) => wires(net.lines, new Map(net.words.map((w) => [w.id, rect(w)]))).flatMap((w, i) => {
    if (!w || net.lines[i][0] === but || net.lines[i][1] === but) return []
    const n = Math.max(1, Math.ceil(Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) / 20))
    return Array.from({ length: n + 1 }, (_, k) => ({ x: w.a.x + (w.b.x - w.a.x) * k / n - 3, y: w.a.y + (w.b.y - w.a.y) * k / n - 3, w: 6, h: 6 }))
  })
  const spot = (a: Rect, size: { w: number; h: number }, ...but: (number | undefined)[]) => placeAround(a, [...boxes(...but), ...along(but.at(-1))], { size, lineBlockers: boxes(...but) })
  /** 書き終えた文字が、親やほかの物に近すぎたら置き直す（書く前は大きさが分からないため） */
  const settle = (me: number, from: number) => {
    const w = word(me), a = word(from)
    if (!w || !a) return
    const r = rect(w), A = rect(a), others = [...boxes(me, from), ...along(me)]
    if (gap(r, A) >= 30 && others.every((o) => gap(r, o) >= 16) && !boxes(me, from).some((b) => segHitsRect(A.x + A.w / 2, A.y + A.h / 2, r.x + r.w / 2, r.y + r.h / 2, b))) return
    Object.assign(w, spot(A, { w: r.w, h: r.h }, from, me))
    note(); draw()
  }

  // ---- 書く ----
  /** 書いている間も、つなぐ線を出しておく */
  const tie = () => {
    svg.querySelector('.tie')?.remove()
    const a = word(ed?.from)
    if (!ed || !a) return
    const x = wires([[0, 1, 0, 0, '']], new Map([[0, rect(a)], [1, { x: ed.x, y: ed.y, w: parseFloat(ed.area.style.width) || 45, h: parseFloat(ed.area.style.height) || 29 }]]))[0]!
    const l = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    l.setAttribute('class', 'tie'); l.setAttribute('d', x.d)
    svg.append(l)
  }
  const size = () => {
    if (!ed) return
    const s = shape(ed.area.value || ' ')
    Object.assign(ed.area.style, { width: `${Math.max(s.w + 2, 45)}px`, height: `${s.h}px` })
    ed.area.classList.toggle('long', s.long)
    tie()
  }
  /** 書き終える。書いた言葉の番号を返す */
  const finish = (): number | undefined => {
    if (!ed) return
    const { area, word: w, from, x, y } = ed, text = area.value.replace(/\s+$/, '')
    ed = undefined
    area.remove()
    if (w !== undefined) {
      if (!filled(text)) { sel = new Set([w]); wire = new Set(); remove(); return }
      if (word(w)!.text !== text) change(() => { word(w)!.text = text }); else draw()
      return w
    }
    if (filled(text)) { const me = add(text, { x, y }, from); if (from !== undefined) settle(me, from); return me }
    note()
    draw()
  }
  const write = (o: { word?: number; from?: number; x: number; y: number }) => {
    finish()
    const area = h('textarea', { rows: 1, spellcheck: 'false', 'aria-label': t('言葉') })
    area.value = word(o.word)?.text ?? ''
    Object.assign(area.style, { left: `${o.x}px`, top: `${o.y}px` })
    ed = { area, ...o }
    draw()
    sheet.append(area)
    size()
    area.focus({ preventScroll: true })
    see({ x: o.x, y: o.y, w: 110, h: 30 })
    area.addEventListener('input', () => { size(); note() })
    area.addEventListener('blur', () => { if (ed?.area === area && document.hasFocus()) finish() })
    area.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); board.focus() }
      else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault(); e.stopPropagation()
        const from = ed?.from, w = finish()
        if (w === undefined) return
        sel = new Set()
        if (e.key === 'Tab') return next(w, w)
        const up = from ?? net.lines.find((l) => l[1] === w)?.[0]
        next(up, up ?? w)
      }
    })
  }
  const rewrite = (i: number) => { const w = word(i)!; choose([i]); write({ word: i, x: w.x, y: w.y }) }
  /** near のそばに、次の言葉を書き始める。from があれば線でつなぐ */
  const next = (from: number | undefined, near: number) => { const a = word(near); if (a) write({ from, ...spot(rect(a), { w: 90, h: 28 }, near) }) }
  /** はみ出していたら、見える所まで動かす */
  const see = (r: Rect) => {
    const x = r.x * Z + X, y = r.y * Z + Y, W = board.clientWidth, H = board.clientHeight - 64
    X += x < 12 ? 12 - x : Math.min(0, Math.max(W - 12 - x - r.w * Z, 12 - x))
    Y += y < 12 ? 12 - y : Math.min(0, Math.max(H - 12 - y - r.h * Z, 12 - y))
    look()
  }
  const world = (x: number, y: number) => { const r = board.getBoundingClientRect(); return { x: (x - r.left - X) / Z, y: (y - r.top - Y) / Z } }
  /** 横から。text が無ければリンクだけ（選んでいる言葉にまだ無ければ、その言葉に付く） */
  const quote = async (ref: string, text?: string) => {
    if (ed) { const w = finish(); sel = new Set(w === undefined ? [] : [w]) }
    const [name, block] = ref.split('#')
    // 目印は、リンクする所までしか付けない
    if (block) await app.store.editDay(name, (e) => { const l = J.marked(e, app.settings.lines, +block); return l.length === e.length ? e : l })
    const from = sel.size === 1 ? word([...sel][0]) : undefined
    if (text === undefined && from && !from.ref) return change(() => { word(from.id)!.ref = ref })
    const what = text ?? refLabel(ref), d = shape(what), one = { w: d.w, h: d.h }
    let at: { x: number; y: number }
    if (from) at = spot(rect(from), one, from.id)
    else {
      const c = world(board.getBoundingClientRect().left + board.clientWidth / 2, board.getBoundingClientRect().top + board.clientHeight / 2), r = { x: Math.round(c.x - d.w / 2), y: Math.round(c.y - d.h / 2), ...one }
      at = boxes().every((o) => gap(o, r) >= 16) ? { x: r.x, y: r.y } : spot({ ...c, w: 0, h: 0 }, one)
    }
    add(what, { x: Math.round(at.x), y: Math.round(at.y) }, from?.id, ref)
    see({ ...at, ...one })
  }

  // ---- 右クリックの小さい窓（webbing と同じ並び）。開いている間は R と数字も効く ----
  const go = (ref: string) => { const [n, b] = ref.split('#'); void app.go(app.place(n, b)) }
  const menu = (x: number, y: number, rows: (HTMLElement | false | undefined)[], keys: Record<string, () => void> = {}) => {
    const d = h('dialog', { class: 'menu web-menu', onclick: () => end(), onclose: () => d.remove(), oncontextmenu: (e: Event) => { e.preventDefault(); end() } }, rows)
    // 閉じた時の焦点は、押したボタンではなく網に
    const end = () => { d.close(); if (!ed) board.focus({ preventScroll: true }) }
    d.addEventListener('keydown', (e) => { const f = !e.ctrlKey && !e.altKey && keys[e.key.toLowerCase()]; if (f) { e.preventDefault(); end(); f() } })
    document.body.append(d)
    d.showModal()
    const r = d.getBoundingClientRect()
    d.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`
    d.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`
  }
  const act = (name: Parameters<typeof icon>[0], label: string, run: () => void) => h('button', { type: 'button', onclick: run }, icon(name), h('span', null, label))
  const dots = (label: string, on: number | undefined, run: (c: number) => void) => h('div', { class: 'web-colors' }, COLORS.map((c) => h('button', { type: 'button', class: `c${c}`, 'aria-label': `${label} ${c}`, 'aria-pressed': String(on === c), onclick: () => run(c) })))
  const same = <T>(l: T[]) => (l.every((x) => x === l[0]) ? l[0] : undefined)
  const wordMenu = (i: number, x: number, y: number) => {
    finish()
    if (!sel.has(i)) choose([i])
    const one = sel.size === 1 ? word(i)! : undefined
    menu(x, y, [h('div', { class: 'web-acts' }, one && act('edit', t('直す'), () => rewrite(i)), one?.ref && act('page', t('元の所を開く'), () => go(one.ref!)), act('trash', t('消す'), remove)),
      dots(t('背景'), same(net.words.filter((w) => sel.has(w.id)).map((w) => w.fill ?? 0)), paintWords)],
    { ...(one ? { r: () => rewrite(i) } : {}), ...Object.fromEntries(COLORS.map((c) => [String(c), () => paintWords(c)])), delete: remove })
  }
  const setKind = (k: LinkKind) => { const l = chosen(); change(() => { for (const x of l) x[2] = KINDS.indexOf(k) }) }
  const wireMenu = (k: string, x: number, y: number) => {
    finish()
    if (!wire.has(k)) choose([], [k])
    const l = chosen(), kind = same(l.map((x) => x[2]))
    menu(x, y, [h('div', { class: 'web-acts' }, act('flip', t('反転'), flip), l.length === 1 && act('edit', t('文字'), () => label(k)), act('trash', t('消す'), remove)),
      dots(t('色'), same(l.map((x) => x[3])), (c) => change(() => { for (const x of l) x[3] = c })),
      ...NEW_KINDS.map((n) => {
        const s = h('span', { class: 'web-kind' })
        s.innerHTML = `<svg width="64" height="14" viewBox="0 0 64 14" aria-hidden="true">${kindPreview(n)}</svg>`
        return h('button', { type: 'button', class: 'web-line', 'aria-pressed': String(KINDS[kind ?? -1] === n), onclick: () => setKind(n) }, s, h('span', null, NAMES[n]()))
      })], { r: flip, delete: remove })
  }
  /** 線の文字。空にすると消える */
  const label = (k: string) => {
    finish()
    const l = net.lines.find((x) => key(x) === k), w = wires(net.lines, new Map(net.words.map((x) => [x.id, rect(x)])))[net.lines.indexOf(l!)]
    if (!l || !w) return
    const i = h('input', { class: 'web-label', 'aria-label': t('線の文字'), style: { left: `${(w.a.x + w.b.x) / 2}px`, top: `${(w.a.y + w.b.y) / 2}px` } })
    i.value = l[4]
    let done = false
    const end = () => { if (done) return; done = true; i.remove(); const v = i.value.trim(); if (v !== l[4]) change(() => { const x = net.lines.find((x) => key(x) === k); if (x) x[4] = v }) }
    i.addEventListener('blur', end)
    i.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); board.focus() } })
    // メニューが閉じて、焦点が戻った後に
    setTimeout(() => { sheet.append(i); i.focus({ preventScroll: true }) })
  }

  // ---- 下のボタン。範囲選択・矢印・操作は、指で使う時だけ ----
  const flag = (m: 'select' | 'link', label: string, tip: string) => h('button', { type: 'button', class: 'txtbtn', title: tip, 'aria-pressed': 'false', onclick: () => { finish(); mode = mode === m ? undefined : m; draw() } }, label)
  const select = flag('select', t('範囲選択'), t('空いている所をなぞって選ぶ')), link = flag('link', t('矢印'), t('言葉から言葉へなぞってつなぐ'))
  const ops = h('button', { type: 'button', class: 'txtbtn', onclick: () => {
    const r = ops.getBoundingClientRect(), w = ed ? finish() : undefined
    if (w !== undefined) choose([w])
    if (wire.size) wireMenu([...wire][0], r.left, r.top - 330); else if (sel.size) wordMenu([...sel][0], r.left, r.top - 130)
  } }, t('操作'))
  const finger = app.phone || matchMedia('(pointer: coarse)').matches
  const bar = { undo: iconButton('undo', t('戻す'), () => turn(undo, redo)), redo: iconButton('redo', t('やり直す'), () => turn(redo, undo)), side: iconButton('side', t('横に出す'), () => open(!!aside.hidden)) }
  const buttons = [bar.undo, bar.redo, ...(finger ? [select, link, ops] : []), bar.side]
  // 書いている言葉の字を消さないように、押しても入力欄から離れない
  for (const b of buttons) b.addEventListener('mousedown', (e) => e.preventDefault())

  const draw = () => {
    const at = new Map(net.words.map((w) => [w.id, rect(w)]))
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
    svg.innerHTML = wires(net.lines, at).map((x, i) => {
      if (!x) return ''
      const l = net.lines[i], k = KINDS[l[2]], s = l[4] ? shape(l[4]) : undefined, mx = (x.a.x + x.b.x) / 2, my = (x.a.y + x.b.y) / 2
      return `<g class="edge c${lineColor(l)} k-${k}${wire.has(key(l)) ? ' on' : sel.has(l[0]) || sel.has(l[1]) ? ' near' : ''}" data-line="${key(l)}"><path class="hit" d="M${x.a.x},${x.a.y}L${x.b.x},${x.b.y}"/><path class="vis" d="${x.d}"/><path class="end" d="${x.ends.fill}"/><path class="vis brace" d="${x.ends.stroke}"/>${s ? `<rect x="${mx - s.w / 2}" y="${my - s.h / 2}" width="${s.w}" height="${s.h}" rx="4"/><text x="${mx}" y="${my}" text-anchor="middle" dominant-baseline="central">${esc(l[4])}</text>` : ''}</g>`
    }).join('')
    fill(sheet, svg as unknown as Node, net.words.map((w) => {
      if (w.id === ed?.word) return
      const s = shape(w.text), r = at.get(w.id)!
      return h('div', { class: `word${w.fill ? ` f${w.fill}` : ''}${sel.has(w.id) ? ' on' : ''}${s.long ? ' long' : ''}${w.ref ? ' ref' : ''}`, 'data-word': w.id, style: { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` } }, s.rows.join('\n'), w.ref && h('small', null, refLabel(w.ref)))
    }), ed?.area)
    tie()
    hint.hidden = net.words.length > 0 || !!ed
    bar.undo.disabled = !undo.length; bar.redo.disabled = !redo.length
    select.setAttribute('aria-pressed', String(mode === 'select')); link.setAttribute('aria-pressed', String(mode === 'link')); ops.disabled = !sel.size && !wire.size && !ed
  }
  const hint = h('p', { class: 'web-hint' }, t('空いている所を押して書く'))

  // ---- 押す・なぞる・つまむ（webbing と同じ） ----
  // マウス：左は、言葉からなぞると線・空きからなぞると範囲選択。右は、言葉なら動かす・空きなら画面を動かす・押すだけならメニュー
  // 指：言葉をなぞると動かす・空きをなぞると画面を動かす。「矢印」「範囲選択」を押すとマウスの左と同じ
  type Drag = { x: number; y: number; word?: number; line?: string; right: boolean; touch: boolean; add: boolean; do?: 'move' | 'pan' | 'link' | 'rubber'; from: { x: number; y: number }; old: Set<number>; start?: Map<number, { x: number; y: number }>; el?: Element }
  const touch = new Map<number, { x: number; y: number }>()
  let twice: { line: string; at: number } | undefined
  let drag: Drag | undefined, pinch: { d: number; x: number; y: number } | undefined
  const two = () => { const [a, b] = [...touch.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
  const zoom = (k: number, x: number, y: number) => {
    const r = board.getBoundingClientRect(), z = Math.max(0.1, Math.min(4, Z * k))
    X = x - r.left - (x - r.left - X) * z / Z; Y = y - r.top - (y - r.top - Y) * z / Z; Z = z
  }
  const over = (x: number, y: number, but?: number) => { for (const e of document.elementsFromPoint(x, y)) { const w = e.closest<HTMLElement>('[data-word]')?.dataset.word; if (w !== undefined && +w !== but) return +w } }
  const drop = () => { drag?.el?.remove(); drag = undefined; for (const x of sheet.querySelectorAll('.over')) x.classList.remove('over') }
  board.addEventListener('contextmenu', (e) => e.preventDefault())
  // 押しただけでは、書いている所から離れない（離れるのは、押し終えた時に）
  board.addEventListener('mousedown', (e) => { if (!(e.target as Element).closest('textarea,input')) e.preventDefault() })
  board.addEventListener('pointerdown', (e) => {
    const el = e.target as Element
    if (el.closest('textarea,input') || (e.button !== 0 && e.button !== 2)) return
    e.preventDefault()
    touch.set(e.pointerId, { x: e.clientX, y: e.clientY })
    board.setPointerCapture(e.pointerId)
    if (touch.size === 2) { const m = drag?.do === 'move'; drop(); if (m) draw(); pinch = two(); return }
    const w = el.closest<HTMLElement>('[data-word]')?.dataset.word
    drag = { x: e.clientX, y: e.clientY, word: w === undefined ? undefined : +w, line: el.closest<SVGElement>('[data-line]')?.dataset.line, right: e.button === 2, touch: e.pointerType === 'touch', add: e.ctrlKey || e.metaKey, from: { x: X, y: Y }, old: e.ctrlKey || e.metaKey ? new Set(sel) : new Set() }
  })
  board.addEventListener('pointermove', (e) => {
    if (!touch.has(e.pointerId)) return
    touch.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch && touch.size === 2) { const n = two(); zoom(n.d / pinch.d, n.x, n.y); X += n.x - pinch.x; Y += n.y - pinch.y; pinch = n; look(); return }
    const d = drag
    if (!d) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.do) {
      if (Math.hypot(dx, dy) < 5) return
      finish()
      d.do = d.word !== undefined ? (d.right || (d.touch && mode !== 'link') ? 'move' : 'link') : d.right || (d.touch && mode !== 'select') ? 'pan' : 'rubber'
      if (d.do === 'move') { if (!sel.has(d.word!)) choose([d.word!]); d.start = new Map(net.words.filter((w) => sel.has(w.id)).map((w) => [w.id, { x: w.x, y: w.y }])); undo.push(copy(net)); redo.length = 0 }
      if (d.do === 'rubber') { d.el = h('div', { class: 'web-rubber' }); board.append(d.el) }
      if (d.do === 'link') { d.el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); d.el.setAttribute('class', 'drag'); svg.append(d.el) }
    }
    if (d.do === 'pan') { X = d.from.x + dx; Y = d.from.y + dy; look() }
    else if (d.do === 'move') { for (const [i, s] of d.start!) { const w = word(i); if (w) { w.x = Math.round(s.x + dx / Z); w.y = Math.round(s.y + dy / Z) } } draw() }
    else if (d.do === 'link') {
      const r = rect(word(d.word)!), q = world(e.clientX, e.clientY), o = over(e.clientX, e.clientY, d.word)
      d.el!.setAttribute('d', `M${r.x + r.w / 2},${r.y + r.h / 2}L${q.x},${q.y}`)
      for (const x of sheet.querySelectorAll<HTMLElement>('.word')) x.classList.toggle('over', +x.dataset.word! === o)
    } else {
      const b = board.getBoundingClientRect(), x0 = Math.min(d.x, e.clientX), y0 = Math.min(d.y, e.clientY), x1 = Math.max(d.x, e.clientX), y1 = Math.max(d.y, e.clientY)
      Object.assign((d.el as HTMLElement).style, { left: `${x0 - b.left}px`, top: `${y0 - b.top}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` })
      const p0 = world(x0, y0), p1 = world(x1, y1), q = { ...p0, w: p1.x - p0.x, h: p1.y - p0.y }
      const got = net.words.filter((w) => { const r = rect(w); return r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y }).map((w) => w.id)
      // 囲んだ所に言葉が無く、線だけなら、その線を選ぶ
      const l = got.length || d.old.size ? [] : wires(net.lines, new Map(net.words.map((w) => [w.id, rect(w)]))).flatMap((w, i) => (w && segHitsRect(w.a.x, w.a.y, w.b.x, w.b.y, q, 0) ? [key(net.lines[i])] : []))
      choose([...d.old, ...got], l)
    }
  })
  const up = (e: PointerEvent, ok: boolean) => {
    if (!touch.delete(e.pointerId)) return
    if (pinch) { if (touch.size < 2) pinch = undefined; return }
    const d = drag
    if (!d) return
    const o = d.do === 'link' ? over(e.clientX, e.clientY, d.word) : undefined
    drop()
    if (d.do === 'move') { note(); return draw() }
    if (d.do === 'link' && ok) { if (o !== undefined) return join(d.word!, o); const q = world(e.clientX, e.clientY); return write({ from: d.word, x: Math.round(q.x), y: Math.round(q.y - 10) }) }
    if (d.do || !ok) return
    if (d.right) {
      if (d.word !== undefined) return wordMenu(d.word, e.clientX, e.clientY)
      if (d.line !== undefined) return wireMenu(d.line, e.clientX, e.clientY)
      const q = world(e.clientX, e.clientY)
      return menu(e.clientX, e.clientY, [act('edit', t('新しい言葉'), () => write({ x: Math.round(q.x), y: Math.round(q.y - 10) }))])
    }
    if (d.word !== undefined) {
      if (!d.add) return rewrite(d.word)
      const s = new Set(sel)
      if (!s.delete(d.word)) s.add(d.word)
      choose(s)
    } else if (d.line !== undefined) {
      finish()
      // 続けて2回押すと、線の文字
      const again = twice?.line === d.line && e.timeStamp - twice.at < 450
      twice = { line: d.line, at: e.timeStamp }
      if (again) { choose([], [d.line]); return label(d.line) }
      const s = d.add ? new Set(wire) : new Set<string>()
      if (!s.delete(d.line)) s.add(d.line)
      choose([], s)
    } else if (ed) { const w = finish(); if (w !== undefined && sel.size) draw() }
    else if (!d.add) { choose(); const q = world(e.clientX, e.clientY); return write({ x: Math.round(q.x), y: Math.round(q.y - 10) }) }
    board.focus({ preventScroll: true })
  }
  board.addEventListener('pointerup', (e) => up(e, true))
  board.addEventListener('pointercancel', (e) => up(e, false))
  board.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (e.ctrlKey) zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); else { X -= e.deltaX; Y -= e.deltaY }
    look()
  }, { passive: false })
  /** 全体が見えるように */
  const whole = () => {
    const all = net.words.map(rect)
    if (!all.length) return
    const x = Math.min(...all.map((r) => r.x)), y = Math.min(...all.map((r) => r.y)), w = Math.max(...all.map((r) => r.x + r.w)) - x, H = Math.max(...all.map((r) => r.y + r.h)) - y
    const W = board.clientWidth, T = board.clientHeight - 56
    Z = Math.max(0.1, Math.min(1, (W - 60) / w, (T - 60) / H)); X = (W - w * Z) / 2 - x * Z; Y = (T - H * Z) / 2 - y * Z
    look()
  }

  // ---- キー（webbing と同じ） ----
  /** つながっている言葉を、先の先まで。only = 線を引いた向きだけ */
  const linked = (only: boolean) => {
    const got = new Set(sel), more = [...sel]
    for (let i; (i = more.pop()) !== undefined;) for (const l of net.lines) for (const n of [l[0] === i ? l[1] : undefined, !only && l[1] === i ? l[0] : undefined]) if (n !== undefined && !got.has(n)) { got.add(n); more.push(n) }
    return got
  }
  const take = () => {
    const words = net.words.filter((w) => sel.has(w.id)), mark = words.map((w) => w.text).join('\n')
    clip = { net: copy({ title: '', words, lines: net.lines.filter((l) => sel.has(l[0]) && sel.has(l[1])) }), mark }
    void app.host.copy(mark)
  }
  const paste = async () => {
    const text = (await app.host.paste()).replace(/\r\n?/g, '\n').trim()
    if (!clip || clip.mark.trim() !== text) { if (filled(text)) choose([add(text, spot({ ...world(board.getBoundingClientRect().left + board.clientWidth / 2, board.getBoundingClientRect().top + board.clientHeight / 2), w: 0, h: 0 }, shape(text)))]); return }
    const to = new Map(clip.net.words.map((w) => [w.id, id++]))
    change(() => { for (const w of clip!.net.words) net.words.push({ ...w, id: to.get(w.id)!, x: w.x + 24, y: w.y + 24 }); for (const l of clip!.net.lines) net.lines.push([to.get(l[0])!, to.get(l[1])!, l[2], l[3], l[4]]) })
    for (const w of clip.net.words) { w.x += 24; w.y += 24 }
    choose(to.values())
  }
  const keys = (e: KeyboardEvent): boolean => {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, bare = !mod && !e.altKey, one = sel.size === 1 ? [...sel][0] : undefined
    if (wire.size && !sel.size && bare) {
      if (k === 'r') return flip(), true
      if (/^[1-5]$/.test(e.key)) return setKind(NEW_KINDS[+e.key - 1]), true
    }
    if (sel.size && bare && /^[0-8]$/.test(e.key)) return paintWords(+e.key), true
    if (bare && (k === 'delete' || k === 'backspace')) return remove(), true
    if (mod && k === 'z') return e.shiftKey ? turn(redo, undo) : turn(undo, redo), true
    if (mod && k === 'y') return turn(redo, undo), true
    if (mod && k === 'a') return choose(net.words.map((w) => w.id)), true
    if (e.altKey && !mod && k === 'a' && sel.size) return choose(linked(e.shiftKey)), true
    if (mod && k === '0') return whole(), true
    if (mod && k === 'c' && sel.size) return take(), true
    if (mod && k === 'x' && sel.size) return take(), remove(), true
    if (mod && k === 'v') return void paste(), true
    if (bare && k === 'enter' && one !== undefined) return rewrite(one), true
    if (bare && k === 'tab' && !e.shiftKey && one !== undefined) return next(one, one), true
    return false
  }
  title.addEventListener('input', () => { net.title = title.value; note() })
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); board.focus() } })

  // ---- 横：箇条書きとジャーナル ----
  const find = h('input', { type: 'search', placeholder: t('検索'), 'aria-label': t('検索') }), list = h('div', { class: 'web-list' })
  /** 横に出している所。網を開いた所とは関係なく、どこへでも動ける */
  let kind: Kind = 'toc', asked = 0, where = p.name
  const nav = h('div', { class: 'web-nav' }), step = steps(app, () => where, (to) => move(to))
  const route = () => { fill(nav, layers(app, () => where, async (k) => move(await near(app, where, k))), step.el); void step.paint() }
  const move = (to: string) => { where = to; find.value = ''; route(); return load(true) }
  const load = async (top = false) => {
    const n = ++asked, words = terms(find.value), out: Group[] = []
    if (words.length) for (const f of await app.store.names()) {
      const raw = await app.store.read(f)
      if (raw === null || n !== asked) continue
      const l = dates.kind(f) === 'day' ? stamp.join(await marked(app, f)) : toLines(raw)
      for (const x of searchFile(f, l, words, kind === 'toc' ? 'sum' : 'journal')) out.push({ ref: x.block !== undefined ? `${f}#${x.block}` : x.section ?? f, rows: [x.text] })
      if (out.length >= 200) break
    } else out.push(...await groups(app, where, kind))
    if (n !== asked) return
    const was = list.scrollTop
    fill(list, !words.length && h('h2', null, shown(where).main, shown(where).sub && h('small', null, ` ${shown(where).sub}`)), out.length ? out.map((g) => h('section', null,
      h('div', { class: 'web-from' }, h('button', { type: 'button', class: 'web-ref', title: t('リンクだけを入れる'), onclick: () => void quote(g.ref) }, refLabel(g.ref)), h('span', { class: 'grow' }), iconButton('page', t('元の所を開く'), () => go(g.ref))),
      g.rows.map((r) => h('button', { type: 'button', class: 'web-row', onclick: () => void quote(g.ref, r) }, r)))) : h('p', { class: 'none' }, words.length ? t('見つかりませんでした') : t('まだ書いていない')))
    // ジャーナルは、最後に書いた所から
    list.scrollTop = !top ? was : kind === 'journal' && !words.length && dates.kind(where) === 'day' ? list.scrollHeight : 0
  }
  const pick = (k: Kind) => { kind = k; void load(true) }
  const tabs = h('div')
  const paint = () => fill(tabs, choice<Kind>([{ v: 'toc', label: t('箇条書き') }, { v: 'journal', label: t('ジャーナル') }], kind, pick))
  find.addEventListener('input', () => void load(true))
  const aside = h('aside', { class: 'web-side', 'aria-label': t('もとの文') }, nav, h('div', { class: 'web-pick' }, find, tabs), list)
  // 押しても、書いている言葉から離れない（離れるのは quote の中で）
  list.addEventListener('mousedown', (e) => e.preventDefault())
  const open = (on: boolean) => {
    // 左に出しても、網は画面の同じ所に
    const x = board.getBoundingClientRect().left
    aside.hidden = !on
    X -= board.getBoundingClientRect().left - x
    look(); bar.side.setAttribute('aria-pressed', String(on)); const w = word([...sel][0]); if (w && on) see(rect(w))
  }
  const s = p.spot as { x: number; y: number; z: number; side: boolean; kind: Kind; top: number; q: string; where: string } | undefined
  if (s) { kind = s.kind; find.value = s.q; where = s.where } else if (!(await groups(app, p.name, 'toc')).length) kind = 'journal'
  paint()
  route()
  open(s?.side ?? !app.phone)

  let saving: Promise<void> = Promise.resolve()
  const leave = () => {
    const run = async () => {
      finish()
      const text = JSON.stringify(net)
      if (text === base || empty(net)) return app.remember(DRAFT, '')
      old = await keep(app, net, old, day)
      p.file = old.file
      base = text
      app.remember(DRAFT, '')
    }
    const x = saving.then(run)
    saving = x.catch(() => {})
    return x
  }
  const quit = () => void app.leave()
  const typing = (e: KeyboardEvent) => (e.target as HTMLElement).matches?.('input,textarea')
  const el = h('div', { class: 'screen web' },
    h('header', { class: 'top' }, backButton(app, quit), title, tools(app, () => p.name, 'web', quit)),
    h('div', { class: 'web-main' }, aside, h('div', { class: 'web-pane' }, board, hint, h('div', { class: 'web-bar' }, buttons))))
  svg.setAttribute('class', 'web-lines')
  return {
    el, leave,
    refresh: () => load(),
    spot: () => ({ x: X, y: Y, z: Z, side: !aside.hidden, kind, top: list.scrollTop, q: find.value, where }),
    shown() {
      if (s) { X = s.x; Y = s.y; Z = s.z } else whole()
      look(); draw()
      void load(true).then(() => { if (s) list.scrollTop = s.top })
      board.focus()
    },
    key(e) {
      if (e.isComposing || e.keyCode === 229) return false
      if (e.key === 'Escape') { if (typing(e)) board.focus(); else if (sel.size || wire.size) choose(); else quit(); return true }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { finish(); open(true); find.focus(); find.select(); return true }
      if (typing(e) || (e.target as HTMLElement).closest?.('button')) return false
      return keys(e)
    },
  }
}
