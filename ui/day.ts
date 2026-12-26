import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import * as J from '../core/journal.ts'
import * as stamp from '../core/stamp.ts'
import { toLines } from '../core/text.ts'
import type { App, Place, View } from './app.ts'
import { composer, filesOf, grow } from './composer.ts'
import { fill, h, icon } from './dom.ts'
import { backButton, choice, iconButton, layers, second, steps, tools } from './head.ts'
import { dayName, t } from './lang.ts'
import { page } from './page.ts'
import { body, bullet, inline, quoteDate } from './render.ts'

export function dateHead(app: App, name: string, go: () => void): HTMLElement {
  const [y, m, d] = name.split('-')
  const day = h('span', { class: name === dates.today() ? 'd today' : 'd' }, d)
  return h('h1', { class: 'date' },
    h('button', { type: 'button', class: 'datebtn', 'aria-label': `${dates.title(name)} ${t('週へ')}`, onclick: go }, h('span', { class: 'y' }, y), h('span', null, m), day, icon('down', 14)))
}

export async function dayView(app: App, p: Extract<Place, { v: 'day' }>): Promise<View> {
  const paged = app.settings.write === 'page' && !app.phone
  let current = p.name
  const slot = h('div', { class: 'slot' })
  const header = () => fill(slot, dateHead(app, current, () => void app.go({ v: 'upper', name: dates.parent(current)!, focus: current })))
  header()
  const tabs = layers(app, () => current), step = steps(app, () => current), low = app.phone && second(tabs, step.el)
  const top = h('header', { class: 'top' }, app.phone ? backButton(app, undefined, app.canBack) : [tabs, step.el], slot, app.phone && h('span', { class: 'grow' }),
    !app.phone && choice([{ v: 'chat' as const, label: t('チャット'), icon: 'chat' as const }, { v: 'page' as const, label: t('ページ'), icon: 'page' as const }], paged ? 'page' : 'chat',
      async (v) => { await app.set({ write: v }); await app.go({ v: 'day', name: current }, { replace: true }) }, t('書く時')),
    tools(app, () => current))
  if (paged) {
    const v = await page(app, p.name, p)
    return { ...v, el: h('div', { class: 'screen' }, top, low, v.el) }
  }

  // ---- チャット ----
  const flow = h('div', { class: 'flow' })
  const scroll = h('main', { class: 'scroll chat', tabindex: -1 }, h('div', { class: 'push' }), flow)
  const bar = composer(app)
  const names = async () => { const n = (await app.store.names()).filter((x) => dates.kind(x) === 'day'); return n.includes(app.writing) ? n : [...n, app.writing].sort(dates.newer) }
  const parts = new Map<string, { el: HTMLElement; raw: string | null }>()

  const say = (name: string, b: J.Bubble): HTMLElement => {
    const lines = b.quote ? b.lines.slice(1) : b.lines
    const el = h('div', { class: 'bubble', 'data-from': b.from, 'data-at': b.at.slice(b.quote ? 1 : 0).join() },
      b.quote && h('button', { type: 'button', class: 'quote', onclick: (e: Event) => { e.stopPropagation(); void app.go(app.place(b.quote!.name, b.quote!.id)) } }, h('small', null, quoteDate(b.quote)), h('span', null, b.quote.text)),
      h('div', { class: 'say' }, lines.length === 1 && J.quoteOf(lines[0]) ? inline(lines[0], app.links) : body(lines, app.links)),
      b.time && h('time', { datetime: b.time }, `${+b.time.slice(11, 13)}:${b.time.slice(14, 16)}`))
    // 時刻が最後の行に並ぶように、その分の空きを行の終わりに置く
    const end = el.querySelector<HTMLElement>('.say > :last-child') ?? el.querySelector<HTMLElement>('.say')!
    if (b.time && !end.querySelector('img') && !end.matches('img,hr')) { (end.querySelector('.txt') ?? end).append(h('span', { class: 'timegap', 'aria-hidden': true })); el.classList.add('timed') }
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
  /** 続けて書いた分（10分以内）は、ひとまとまり。しっぽは最後の吹き出しだけに付く */
  const tail = (b: J.Bubble, next?: J.Bubble | J.Rule): boolean => next?.kind !== 'bubble' || (!!b.time && !!next.time && Date.parse(next.time) - Date.parse(b.time) >= 600_000)
  /** 区切り。PC は重ねると × が出る。スマホは長押し */
  const divider = (name: string, e: stamp.Entry[], b: J.Rule): HTMLElement => {
    const drop = async () => {
      const c = await app.store.editDay(name, (now) => J.removeRule(now, e, b.from))
      app.changed()
      if (c.after !== c.before) app.toast(t('消しました'), t('戻す'), () => app.undo(c))
    }
    const el = h('div', { class: 'rule' }, h('hr'), !app.phone && h('button', { type: 'button', class: 'ic', 'aria-label': t('区切りを消す'), title: t('区切りを消す'), onclick: () => void drop() }, icon('close')))
    el.addEventListener('contextmenu', (x) => { x.preventDefault(); popup(x.clientX, x.clientY, [[t('区切りを消す'), () => void drop(), true]]) })
    return el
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
    fill(el, area, h('div', { class: 'fixbar' }, iconButton('close', t('やめる'), () => void done(false)), iconButton('done', t('直す'), () => void done(true))))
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
      J.bubbles(e).map((b, i, all) => {
        if (b.kind === 'rule') return divider(name, e, b)
        const row = say(name, b)
        row.classList.toggle('tail', tail(b, all[i + 1]))
        return row
      }))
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
    // ブロックへ飛んだら、書いた時に見えていた所を一番上に
    if (id && !id.startsWith('r')) {
      const k = (el.dataset.at ?? '').split(',').filter((x) => x && +x < i).length
      ;(el.querySelector(`.say [data-i="${k}"]`) ?? el).scrollIntoView({ block: 'start' })
    } else el.scrollIntoView({ block: 'center' })
    el.classList.add('flash')
    setTimeout(() => el.classList.remove('flash'), 1600)
  }
  // 一番上を越えたら前の日、一番下を越えたら次の日
  let busy = false
  const more = async (dir: 1 | -1) => {
    if (busy || !app.settings.before) return
    busy = true
    try {
      const all = await names(), have = [...parts.keys()].sort(dates.newer)
      const i = all.indexOf(dir > 0 ? have[0] : have[have.length - 1])
      const next = all[i - dir]
      if (i < 0 || !next) return
      const el = await draw(next)
      // 足しても、見えている行は動かさない（日付の札が出て、下に足した時もずれる）
      const top = scroll.getBoundingClientRect().top, line = [...flow.querySelectorAll('.bubble')].find((x) => x.getBoundingClientRect().bottom > top), y = line?.getBoundingClientRect().top ?? 0, h0 = scroll.scrollHeight
      if (dir > 0) flow.append(el); else flow.prepend(el)
      if (line) scroll.scrollTop += line.getBoundingClientRect().top - y
      else if (dir < 0) scroll.scrollTop += scroll.scrollHeight - h0
      // 続きが出ただけ。最後尾へ飛ばない
      now()
    } finally { busy = false }
  }
  const watch = () => {
    if (scroll.scrollTop < 200) void more(-1)
    if (parts.size && !parts.has(app.writing) && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 200) void more(1)
    const mid = scroll.getBoundingClientRect().top + scroll.clientHeight * 0.4
    const seen = atEnd() ? [...parts.keys()].sort(dates.newer)[0] : [...parts].find(([, x]) => { const r = x.el.getBoundingClientRect(); return r.top <= mid && r.bottom > mid })?.[0]
    if (seen && seen !== current) { current = seen; view.day = seen; app.here = { v: 'day', name: seen }; header(); void step.paint() }
  }
  flow.append(await draw(p.name))
  scroll.addEventListener('scroll', watch, { passive: true })
  scroll.addEventListener('dragover', (e) => e.preventDefault())
  const el = h('div', { class: 'screen' }, top, low, scroll, bar.el)
  el.addEventListener('dragover', (e) => e.preventDefault())
  el.addEventListener('drop', async (e) => { e.preventDefault(); if (e.dataTransfer?.files.length) await app.attach(await filesOf(e.dataTransfer.files)) })
  // 大きさが本当に変わった時だけ。見ていた所へ戻している間と、その直後の知らせでは動かさない
  let was = '', settling = false
  const now = () => { was = sizes(); stick = atEnd() }
  const sizes = () => `${flow.offsetHeight} ${scroll.clientHeight}`
  const size = new ResizeObserver(() => { if (settling || sizes() === was) return; was = sizes(); if (stick) bottom() })
  let stick = p.name === app.writing && !p.id && p.at === undefined
  scroll.addEventListener('scroll', () => { stick = atEnd() }, { passive: true })
  const view: View & { day: string } = {
    el, day: p.name,
    input: {
      ...bar,
      atEnd: () => parts.has(app.writing) && atEnd(),
      end: async () => {
        if (!parts.has(app.writing)) return app.go({ v: 'day', name: app.writing })
        stick = true
        bottom()
      },
    },
    async refresh() {
      if (editing) return
      const end = stick
      for (const n of [...parts.keys()]) await draw(n)
      if (end) bottom()
    },
    spot: () => {
      if (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 2) return { end: true }
      const top = scroll.getBoundingClientRect().top
      for (const [n, x] of parts) if (n === current) for (const e of x.el.querySelectorAll<HTMLElement>('.bubble')) {
        const r = e.getBoundingClientRect()
        if (r.bottom > top) return { from: e.dataset.from, off: r.top - top }
      }
    },
    close: () => size.disconnect(),
    shown() {
      const s = p.spot as { from?: string; off?: number; end?: true } | undefined, seen = s?.from && flow.querySelector<HTMLElement>(`.bubble[data-from="${s.from}"]`)
      if (seen) stick = false
      if (s?.end) stick = true
      size.observe(flow); size.observe(scroll)
      if (seen) void (async () => {
        settling = true
        try {
        // 見ていた行を、同じ高さに。前後の日が足りなくて届かなければ、続きを出してから
        for (let i = 0; i < 40; i++) {
          // 描き直されていたら、今あるほうを
          const part = flow.querySelector<HTMLElement>(`[data-day="${p.name}"] .bubble[data-from="${s!.from}"]`)
          if (!part) return
          const off = () => part.getBoundingClientRect().top - scroll.getBoundingClientRect().top - s!.off!
          scroll.scrollTop += off()
          if (Math.abs(off()) < 1.5 || !app.settings.before) return
          await more(off() > 0 ? 1 : -1)
          await new Promise((f) => setTimeout(f, 15))
        }
        } finally { was = sizes(); settling = false }
      })()
      else if (p.id || p.at !== undefined) reveal(p.name, p.id, p.at)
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
