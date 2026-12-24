import type { App } from './app.ts'
import { h, icon } from './dom.ts'
import { t } from './lang.ts'

export const iconButton = (name: Parameters<typeof icon>[0], label: string, run: () => void) =>
  h('button', { type: 'button', class: 'ic', 'aria-label': label, title: label, onclick: run }, icon(name))
/** 検索と設定 */
export const tools = (app: App) => [
  iconButton('search', t('検索'), () => void app.go({ v: 'search' })),
  iconButton('settings', t('設定'), () => void app.go({ v: 'settings' })),
]
/** どれか1つを選ぶボタンの並び */
export function choice<T>(items: { v: T; label: string }[], now: T, pick: (v: T) => void, label?: string): HTMLElement {
  const el = h('div', { class: 'choice', role: 'group', 'aria-label': label }, items.map((x) => h('button', {
    type: 'button', 'aria-pressed': String(x.v === now), onclick: (e: Event) => {
      for (const b of el.children) b.setAttribute('aria-pressed', String(b === e.currentTarget))
      pick(x.v)
    },
  }, x.label)))
  return el
}
