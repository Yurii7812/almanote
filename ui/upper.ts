import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import { filled } from '../core/text.ts'
import type { App, Place, View } from './app.ts'
import { bullets, fromBody, toBody, type Bullets } from './bullets.ts'
import { composer, filesOf } from './composer.ts'
import { fill, h } from './dom.ts'
import { tools } from './head.ts'
import { name as shown, short, t, weekday } from './lang.ts'
import { body } from './render.ts'

const LAYERS = [['day', '日'], ['week', '週'], ['month', '月'], ['year', '年'], ['index', 'index']] as const

/** その層の、一番近いファイル：上は親をたどり、下はその中の一番新しいもの */
async function near(app: App, from: string, k: dates.Kind): Promise<string> {
  for (let n: string | undefined = from; n; n = dates.parent(n)) if (dates.kind(n) === k) return n
  const inside = (n: string) => { for (let p: string | undefined = n; p; p = dates.parent(p)) if (p === from) return true; return false }
  const last = app.state[`last-${k}`]
  if (last && dates.kind(last) === k && inside(last)) return last
  const all = (await app.store.names()).filter((n) => dates.kind(n) === k)
  let now: string | undefined = app.writing
  while (now && dates.kind(now) !== k) now = dates.parent(now)
  return all.find(inside) ?? now!
}
/** 見出しの左に出す名前。今日だけ赤 */
export function sectionHead(n: string): (Node | string)[] {
  if (dates.kind(n) === 'day') return [String(+n.slice(8)), h('small', null, ` ${weekday(n)}`)]
  return [short(n)]
}

export async function upperView(app: App, p: Extract<Place, { v: 'upper' }>): Promise<View> {
  const { name } = p, kind = dates.kind(name)!
  app.remember(`last-${kind}`, name)
  await app.store.tidy(name)
  const all = (await app.store.names()).filter((n) => dates.kind(n) === kind)
  const prev = all.find((n) => n < name), next = all.filter((n) => n > name).at(-1)
  const nm = shown(name)
  const sum = h('button', { type: 'button', class: app.phone ? 'txtbtn' : 'btn dark', onclick: () => void app.go({ v: 'sum', name, child: p.focus }) }, t('まとめる'))
  const tabs = h('nav', { class: 'tabs' }, LAYERS.map(([k, l]) => h('button', {
    type: 'button', 'aria-current': k === kind ? 'page' : undefined,
    onclick: async () => { if (k === kind) return; if (k === 'day') return app.today(); await app.go({ v: 'upper', name: await near(app, name, k), focus: name }) },
  }, k === 'index' ? l : t(l))))
  const step = (n: string | undefined, label: string) => h('button', { type: 'button', class: 'btn', disabled: !n, onclick: () => void app.go({ v: 'upper', name: n! }, { replace: true }) }, label)
  const LABEL = { week: ['前の週', '次の週'], month: ['前の月', '次の月'], year: ['前の年', '次の年'] } as const
  const steps = kind === 'index' || kind === 'day' ? undefined : h('div', { class: 'steps' }, h('span', { class: 'grow sub' }, app.phone && nm.sub), step(prev, t(LABEL[kind][0])), step(next, t(LABEL[kind][1])))
  const h1 = h('h1', null, nm.main, !app.phone && nm.sub && h('small', null, ` ${nm.sub}`))
  const top = app.phone
    ? [h('header', { class: 'top' }, h1, h('span', { class: 'grow' }), sum, tools(app)), tabs]
    : h('header', { class: 'top' }, h1, tabs, h('span', { class: 'grow' }), sum, tools(app))
  const list = h('div', { class: 'sections' })
  const scroll = h('main', { class: 'scroll' }, h('div', { class: 'col' }, steps, list))
  let raw: string | null = null
  let edit: { child: string; b: Bullets; base: string; timer?: ReturnType<typeof setTimeout> } | undefined

  const save = async () => {
    if (!edit) return
    const { child, b } = edit
    clearTimeout(edit.timer)
    const text = toBody(b.get()).join('\n')
    if (text === edit.base) return
    const was = edit.base
    edit.base = text
    await app.store.editUpper(name, (l) => {
      const now = doc.sectionBody(l, child)
      // 直している間に外で足された行は、後ろに残す
      const other = now.join('\n') === was ? [] : now.filter((x) => filled(x) && !was.split('\n').includes(x) && !text.split('\n').includes(x))
      return doc.setSection(l, child, [...(text ? text.split('\n') : []), ...other])
    })
  }
  const finish = async () => { if (!edit) return; await save(); edit.b.destroy(); edit = undefined; await draw() }
  const open = async (child: string, i: number) => {
    await finish()
    const lines = doc.sectionBody(raw!.split('\n'), child)
    const box = list.querySelector<HTMLElement>(`[data-name="${child}"] .in`)!
    const b = bullets({
      lines: fromBody(lines), label: short(child), change: () => { clearTimeout(edit!.timer); edit!.timer = setTimeout(() => void save(), 500) },
      keys: [{ key: 'Escape', run: () => { void finish(); return true } }],
    })
    edit = { child, b, base: lines.join('\n') }
    fill(box, b.el)
    b.view.contentDOM.addEventListener('blur', () => { if (document.hasFocus()) void finish() })
    b.focus()
    const l = b.view.state.doc.line(Math.max(1, Math.min(i + 1, b.view.state.doc.lines)))
    b.view.dispatch({ selection: { anchor: l.to } })
  }
  const draw = async () => {
    raw = await app.store.read(name)
    const lines = (raw ?? '').split('\n')
    const s = doc.sections(lines)
    fill(list, s.map((x) => {
      const b = doc.sectionBody(lines, x.name)
      const box = h('div', { class: 'in', onclick: (e: MouseEvent) => {
        if ((e.target as HTMLElement).closest('a,img') || edit?.child === x.name || getSelection()?.toString()) return
        void open(x.name, +((e.target as HTMLElement).closest<HTMLElement>('[data-i]')?.dataset.i ?? b.length))
      } }, b.length ? body(b, app.links) : h('p', { class: 'none' }, t('まだ書いていない')))
      return h('section', { 'data-name': x.name }, h('h2', { class: x.name === dates.today() ? 'today' : undefined }, h('button', { type: 'button', onclick: () => void app.go(app.place(x.name)) }, sectionHead(x.name))), box)
    }))
    if (!s.length) fill(list, h('p', { class: 'none' }, t('まだ書いていない')))
  }
  await draw()
  const bar = composer(app)
  const el = h('div', { class: 'screen upper' }, top, scroll, bar.el)
  el.addEventListener('dragover', (e) => e.preventDefault())
  el.addEventListener('drop', async (e) => { e.preventDefault(); if (e.dataTransfer?.files.length) await app.attach(await filesOf(e.dataTransfer.files)) })
  return {
    el,
    refresh: async () => { if (!edit) await draw() },
    flush: save,
    close: () => { clearTimeout(edit?.timer); edit?.b.destroy(); edit = undefined },
    shown() { if (p.focus) list.querySelector(`[data-name="${p.focus}"]`)?.scrollIntoView({ block: 'nearest' }) },
  }
}
