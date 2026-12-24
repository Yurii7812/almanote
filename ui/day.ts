import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import * as J from '../core/journal.ts'
import * as stamp from '../core/stamp.ts'
import { toLines } from '../core/text.ts'
import type { App, Place, View } from './app.ts'
import { composer, filesOf, grow } from './composer.ts'
import { fill, h, icon } from './dom.ts'
import { choice, tools } from './head.ts'
import { dayName, t } from './lang.ts'
import { page } from './page.ts'
import { body, bullet, inline, quoteDate } from './render.ts'

export function dateHead(app: App, name: string, go: () => void): HTMLElement {
  const [y, m, d] = name.split('-')
  const day = h('span', { class: name === dates.today() ? 'd today' : 'd' }, d)
  return h('h1', { class: 'date' }, app.phone && app.canBack && name !== app.writing && h('button', { type: 'button', class: 'ic', 'aria-label': t('戻る'), onclick: () => void app.back() }, icon('back')),
    h('button', { type: 'button', class: 'datebtn', 'aria-label': `${dates.title(name)} ${t('週へ')}`, onclick: go }, h('span', { class: 'y' }, y), h('span', null, m), day, icon('down', 14)))
}

export async function dayView(app: App, p: Extract<Place, { v: 'day' }>): Promise<View> {
  const paged = app.settings.write === 'page' && !app.phone
  let current = p.name
  const slot = h('div', { class: 'slot' })
  const header = () => fill(slot, dateHead(app, current, () => void app.go({ v: 'upper', name: dates.parent(current)!, focus: current })))
  header()
  const top = h('header', { class: 'top' }, slot,
    !app.phone && choice([{ v: 'chat' as const, label: t('チャット') }, { v: 'page' as const, label: t('ページ') }], paged ? 'page' : 'chat',
      async (v) => { await app.set({ write: v }); await app.go({ v: 'day', name: current }, { replace: true }) }, t('書く時')),
    h('button', { type: 'button', class: app.phone ? 'txtbtn' : 'btn dark', onclick: () => void app.go({ v: 'sum', name: current }) }, t('まとめる')), tools(app))
  if (paged) {
    const v = await page(app, p.name, p)
    return { ...v, el: h('div', { class: 'screen' }, top, v.el) }
  }

  // ---- チャット ----
  const flow = h('div', { class: 'flow' })
  const scroll = h('main', { class: 'scroll chat', tabindex: -1 }, h('div', { class: 'push' }), flow)
  const bar = composer(app)
  const names = async () => { const n = (await app.store.names()).filter((x) => dates.kind(x) === 'day'); return n.includes(app.writing) ? n : [...n, app.writing].sort(dates.newer) }
  const parts = new Map<string, { el: HTMLElement; raw: string | null }>()

  const say = (name: string, b: J.Bubble): HTMLElement => {
    const lines = b.quote ? b.lines.slice(1) : b.lines
    const el = h('div', { class: 'bubble', 'data-from': b.from },
      b.quote && h('button', { type: 'button', class: 'quote', onclick: (e: Event) => { e.stopPropagation(); void app.go(app.place(b.quote!.name, b.quote!.id)) } }, h('small', null, quoteDate(b.quote)), h('span', null, b.quote.text)),
      h('div', { class: 'say' }, lines.length === 1 && J.quoteOf(lines[0]) ? inline(lines[0], app.links) : body(lines, app.links)),
      b.time && h('time', { datetime: b.time }, `${+b.time.slice(11, 13)}:${b.time.slice(14, 16)}`))
    const answer = () => {
      // 目に見える最初の行（引用の次）を指す
      const k = b.quote ? 1 : 0
      app.setReply({ name, at: b.at[k], line: b.lines[k], ...timeOf(name, b.at[k]) })
    }
    const row = h('div', { class: 'row' }, !app.phone && h('button', { type: 'button', class: 'ic answer', 'aria-label': t('返事'), title: t('返事'), onclick: answer }, icon('reply')), el)
    const menu = (x: number, y: number) => popup(x, y, [
      [t('返事'), answer],
      [t('コピー'), () => void app.host.copy(b.lines.map((l) => J.quoteOf(l)?.text ?? l).join('\n'))],
      [t('直す'), () => edit(name, b, el)],
      [t('消す'), async () => {
        const c = await app.store.editDay(name, (e) => { const x = J.find(e, b); return x ? J.removeBubble(e, x) : e })
        app.changed()
        if (c.after !== c.before) app.toast(t('消しました'), t('戻す'), () => app.undo(c))
      }, true],
    ])
    el.addEventListener('contextmenu', (e) => { if (getSelection()?.toString() && !app.phone) return; e.preventDefault(); menu(e.clientX, e.clientY) })
    if (app.phone) swipe(row, el, answer)
    return row
  }
  const timeOf = (name: string, at: number) => ({ time: stamp.split(toLines(parts.get(name)?.raw ?? '')[at] ?? '').c })
  const edit = (name: string, b: J.Bubble, el: HTMLElement) => {
    const area = h('textarea', { class: 'fix', 'aria-label': t('直す') })
    area.value = b.lines.join('\n')
    const done = async (keep: boolean) => {
      editing = false
      if (keep && area.value !== b.lines.join('\n')) {
        let found = true
        await app.store.editDay(name, (e) => { const x = J.find(e, b); found = !!x; return x ? J.replaceBubble(e, x, area.value) : e })
        if (!found) { await app.host.copy(area.value); app.toast(t('ほかの所で先に変わっていました。直した文はコピーしてあります')) }
      }
      await draw(name, true)
    }
    editing = true
    fill(el, area, h('div', { class: 'fixbar' }, h('button', { type: 'button', class: 'btn', onclick: () => void done(false) }, t('やめる')), h('button', { type: 'button', class: 'btn dark', onclick: () => void done(true) }, t('直す'))))
    area.addEventListener('input', () => grow(area))
    area.addEventListener('keydown', (e) => {
      if (e.isComposing) return
      if (e.key === 'Escape') { e.stopPropagation(); void done(false) }
      if (e.key === 'Enter' && !e.shiftKey && !app.phone) { e.preventDefault(); void done(true) }
    })
    grow(area)
    area.focus()
  }
  let editing = false

  const draw = async (name: string, force = false): Promise<HTMLElement> => {
    const raw = await app.store.read(name)
    let part = parts.get(name)
    if (part && part.raw === raw && !force) return part.el
    if (!part) { part = { el: h('section', { 'data-day': name }), raw }; parts.set(name, part) }
    part.raw = raw
    const e = raw === null ? [] : stamp.parse(toLines(raw))
    const toc = doc.parse(stamp.texts(e)).items
    fill(part.el, h('div', { class: 'dayline' }, dayName(name)),
      toc.length > 0 && h('div', { class: 'toc' }, toc.map((x) => { const l = bullet(x.ind.length / 2, ...inline(x.text, app.links)); l.addEventListener('click', () => reveal(name, String(x.id))); return l })),
      J.bubbles(e).map((b) => (b.kind === 'rule' ? h('hr') : say(name, b))))
    return part.el
  }
  const atEnd = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60
  const bottom = () => { scroll.scrollTop = scroll.scrollHeight }
  const reveal = (name: string, id?: string, at?: number) => {
    const part = parts.get(name)
    if (!part) return
    const lines = toLines(part.raw ?? '')
    const i = at ?? (id ? doc.target(lines, id) : -1)
    if (i < 0) return
    const rows = [...part.el.querySelectorAll<HTMLElement>('.bubble')]
    const el = rows.filter((x) => +x.dataset.from! <= i).at(-1) ?? part.el
    el.scrollIntoView({ block: 'center' })
    el.classList.add('flash')
    setTimeout(() => el.classList.remove('flash'), 1600)
  }
  // 一番上を越えたら前の日、一番下を越えたら次の日
  let busy = false
  const more = async (dir: 1 | -1) => {
    if (busy) return
    busy = true
    try {
      const all = await names(), have = [...parts.keys()].sort(dates.newer)
      const i = all.indexOf(dir > 0 ? have[0] : have[have.length - 1])
      const next = all[i - dir]
      if (i < 0 || !next) return
      const el = await draw(next), was = scroll.scrollHeight
      if (dir > 0) flow.append(el)
      else { flow.prepend(el); scroll.scrollTop += scroll.scrollHeight - was }
    } finally { busy = false }
  }
  const watch = () => {
    if (scroll.scrollTop < 200) void more(-1)
    if (parts.size && !parts.has(app.writing) && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 200) void more(1)
    const mid = scroll.getBoundingClientRect().top + scroll.clientHeight * 0.4
    const seen = atEnd() ? [...parts.keys()].sort(dates.newer)[0] : [...parts].find(([, x]) => { const r = x.el.getBoundingClientRect(); return r.top <= mid && r.bottom > mid })?.[0]
    if (seen && seen !== current) { current = seen; view.day = seen; app.here = { v: 'day', name: seen }; header() }
  }
  flow.append(await draw(p.name))
  scroll.addEventListener('scroll', watch, { passive: true })
  scroll.addEventListener('dragover', (e) => e.preventDefault())
  const el = h('div', { class: 'screen' }, top, scroll, bar.el)
  el.addEventListener('dragover', (e) => e.preventDefault())
  el.addEventListener('drop', async (e) => { e.preventDefault(); if (e.dataTransfer?.files.length) await app.attach(await filesOf(e.dataTransfer.files)) })
  const size = new ResizeObserver(() => { if (stick) bottom() })
  let stick = p.name === app.writing && !p.id && p.at === undefined
  scroll.addEventListener('scroll', () => { stick = atEnd() }, { passive: true })
  const view: View & { day: string } = {
    el, day: p.name,
    async refresh() {
      if (editing) return
      const end = stick
      for (const n of [...parts.keys()]) await draw(n)
      if (end) bottom()
    },
    close: () => size.disconnect(),
    shown() {
      size.observe(flow); size.observe(scroll)
      if (p.id || p.at !== undefined) reveal(p.name, p.id, p.at)
      else if (stick) bottom()
      if (!app.phone) bar.focus()
      watch()
    },
  }
  return view
}

/** 押した所に出る、小さい一覧 */
export function popup(x: number, y: number, items: [string, () => void, boolean?][]): void {
  const d = h('dialog', { class: 'menu', onclick: () => d.close(), onclose: () => d.remove() },
    items.map(([label, run, red]) => h('button', { type: 'button', class: red ? 'red' : undefined, onclick: () => run() }, label)))
  document.body.append(d)
  d.showModal()
  const r = d.getBoundingClientRect()
  d.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`
  d.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`
}
/** 横へなでると返事 */
function swipe(row: HTMLElement, el: HTMLElement, run: () => void): void {
  let x = 0, y = 0, dx = 0, on = false
  const sign = h('span', { class: 'swipe', 'aria-hidden': true }, icon('reply'))
  row.append(sign)
  row.addEventListener('touchstart', (e) => { x = e.touches[0].clientX; y = e.touches[0].clientY; dx = 0; on = false }, { passive: true })
  row.addEventListener('touchmove', (e) => {
    const mx = e.touches[0].clientX - x, my = e.touches[0].clientY - y
    if (!on && (Math.abs(mx) < 12 || Math.abs(my) > Math.abs(mx))) return
    on = true
    dx = Math.max(-80, Math.min(0, mx))
    el.style.transform = `translateX(${dx}px)`
    sign.style.opacity = String(Math.min(1, -dx / 56))
  }, { passive: true })
  const end = () => { el.style.transform = ''; sign.style.opacity = '0'; if (on && dx < -52) run(); on = false }
  row.addEventListener('touchend', end)
  row.addEventListener('touchcancel', () => { dx = 0; end() })
}
