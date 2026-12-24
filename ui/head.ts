import * as dates from '../core/dates.ts'
import type { App } from './app.ts'
import { h, icon } from './dom.ts'
import { t } from './lang.ts'
import { quick } from './quick.ts'

export const iconButton = (name: Parameters<typeof icon>[0], label: string, run: () => void) =>
  h('button', { type: 'button', class: 'ic', 'aria-label': label, title: label, onclick: run }, icon(name))
/** 検索と設定 */
export const tools = (app: App) => [
  iconButton('search', t('検索'), () => void app.go({ v: 'search' })),
  h('button', { type: 'button', class: 'ic', 'aria-label': t('設定'), title: t('設定'), onclick: (e: Event) => quick(app, e.currentTarget as HTMLElement) }, icon('settings')),
]
/** どれか1つを選ぶボタンの並び */
export function choice<T>(items: { v: T; label: string; icon?: Parameters<typeof icon>[0] }[], now: T, pick: (v: T) => void, label?: string): HTMLElement {
  const el = h('div', { class: 'choice', role: 'group', 'aria-label': label }, items.map((x) => h('button', {
    type: 'button', 'aria-pressed': String(x.v === now), 'aria-label': x.icon && x.label, title: x.icon && x.label, onclick: (e: Event) => {
      for (const b of el.children) b.setAttribute('aria-pressed', String(b === e.currentTarget))
      pick(x.v)
    },
  }, x.icon ? icon(x.icon) : x.label)))
  return el
}

export const LAYERS = [['day', '日'], ['week', '週'], ['month', '月'], ['year', '年'], ['index', 'index']] as const

/** その層の、一番近いファイル：上は親をたどり、下はその中の一番新しいもの */
export async function near(app: App, from: string, k: dates.Kind): Promise<string> {
  for (let n: string | undefined = from; n; n = dates.parent(n)) if (dates.kind(n) === k) return n
  const inside = (n: string) => { for (let p: string | undefined = n; p; p = dates.parent(p)) if (p === from) return true; return false }
  const last = app.state[`last-${k}`]
  if (last && dates.kind(last) === k && inside(last)) return last
  const all = (await app.store.names()).filter((n) => dates.kind(n) === k)
  let now: string | undefined = app.writing
  while (now && dates.kind(now) !== k) now = dates.parent(now)
  return all.find(inside) ?? now!
}
/** 日・週・月・年・index。PC では、どの画面でも左上の同じ場所に出す */
export function layers(app: App, name: () => string, go?: (k: dates.Kind) => unknown): HTMLElement {
  const kind = dates.kind(name())
  return h('nav', { class: 'tabs' }, LAYERS.map(([k, l]) => h('button', {
    type: 'button', 'aria-current': k === kind ? 'page' : undefined,
    onclick: async () => { if (k === kind) return; if (go) return void go(k); if (k === 'day') return app.today(); await app.go({ v: 'upper', name: await near(app, name(), k), focus: name() }) },
  }, k === 'index' ? l : t(l))))
}
