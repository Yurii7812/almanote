import * as dates from '../core/dates.ts'
import type { App } from './app.ts'
import { h, icon } from './dom.ts'
import { t } from './lang.ts'
import { quick } from './quick.ts'

export const iconButton = (name: Parameters<typeof icon>[0], label: string, run: () => void) =>
  h('button', { type: 'button', class: 'ic', 'aria-label': label, title: label, onclick: run }, icon(name))
/** 右上の並び：網・まとめる・検索・設定。どの画面でも同じ場所に出し、開いているもの（on）は、もう一度押すと閉じる */
export const tools = (app: App, name: () => string, on?: 'web' | 'sum', close?: () => void) => {
  const mode = (v: 'web' | 'sum', label: string, run: () => void) => {
    const b = iconButton(v, on === v ? `${t('終わる')}（Esc）` : label, on === v ? close! : run)
    if (on === v) b.setAttribute('aria-pressed', 'true')
    return b
  }
  const all = [
  mode('web', t('網を書く'), () => void app.go({ v: 'web', name: name() })),
  mode('sum', t('まとめる'), () => void app.go({ v: 'sum', name: name(), child: app.here.v === 'upper' ? app.here.focus : undefined })),
  iconButton('search', t('検索'), () => void app.go({ v: 'search' })),
  h('button', { type: 'button', class: 'ic', 'aria-label': t('設定'), title: t('設定'), onclick: (e: Event) => quick(app, e.currentTarget as HTMLElement) }, icon('settings')),
  ]
  // 網を書いている間は使わない。消すとほかがずれるので、薄くする
  if (on === 'web') for (const b of all.slice(1)) b.disabled = true
  return all
}
/** 左上の「戻る」。スマホでは、戻る所が無い時も場所を空けておく（日付が横にずれないように） */
export const backButton = (app: App, run: () => void = () => void app.leave(), show = true): HTMLElement => {
  const b = iconButton('left', t('戻る'), run)
  if (!show) b.style.visibility = 'hidden'
  return b
}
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
    onclick: async () => { if (k === kind && (go || k !== 'day')) return; if (go) return void go(k); if (k === 'day') return app.today(); await app.go({ v: 'upper', name: await near(app, name(), k), focus: name() }) },
  }, k === 'index' ? l : t(l))))
}

/** 同じ階層の前・次。どの画面でも、同じ場所に出す */
export function steps(app: App, name: () => string, move: (to: string) => unknown = (to) => app.jump(to)): { el: HTMLElement; paint(): Promise<void> } {
  const go = (d: 'prev' | 'next') => async () => { const to = (await beside())[d]; if (to) await move(to) }
  const beside = async () => {
    const n = name(), k = dates.kind(n), all = (await app.store.names()).filter((x) => dates.kind(x) === k)
    if (k === 'day' && !all.includes(app.writing)) all.unshift(app.writing)
    return { prev: all.find((x) => x < n), next: all.filter((x) => x > n).at(-1) }
  }
  const prev = iconButton('back', t('前へ'), () => void go('prev')()), next = iconButton('next', t('次へ'), () => void go('next')())
  const paint = async () => { const b = await beside(); prev.disabled = !b.prev; next.disabled = !b.next }
  void paint()
  return { el: h('div', { class: 'steps' }, prev, next), paint }
}
/** スマホの2段目。日・週・月・年・index と、前・次 */
export const second = (...kids: (Node | false | undefined)[]): HTMLElement => h('div', { class: 'second' }, kids)
