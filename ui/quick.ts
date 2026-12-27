// よく切り替えるものだけの、小さい窓（Neovim 版の gT）。切り替えても閉じないので、続けて変えられる
import type { Settings } from '../core/host.ts'
import type { App } from './app.ts'
import { h, icon } from './dom.ts'
import { t } from './lang.ts'

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]
export function quick(app: App, near?: HTMLElement): void {
  const items: [Flag, string][] = [['before', t('前の日も続けて見せる')], ['time', t('書いた時刻')], ['wrap', t('話した言葉の改行')], ['punct', t('句読点を足す')]]
  if (app.host.platform !== 'android') items.push(['arrows', t('Ctrl＋矢印で移動')])
  const before = app.settings.before
  const close = () => { if (d.open) d.close() }
  const d = h('dialog', { class: 'menu quick', 'aria-label': t('よく切り替えるもの'), onclick: (e: Event) => { if (e.target === d) close() }, onclose: () => {
    d.remove()
    if (app.settings.before !== before && app.here.v === 'day') void app.show(app.here)
  } },
    items.map(([k, label]) => {
      const b = h('button', { type: 'button', role: 'switch', 'aria-checked': String(app.settings[k]), onclick: () => {
        void app.set({ [k]: !app.settings[k] })
        b.setAttribute('aria-checked', String(app.settings[k]))
      } }, icon('done'), h('span', null, label))
      return b
    }),
    h('hr'), h('button', { type: 'button', onclick: () => { close(); void app.go({ v: 'settings' }) } }, icon('settings'), h('span', null, t('すべての設定'))))
  d.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const l = [...d.querySelectorAll('button')], i = l.indexOf(document.activeElement as HTMLButtonElement)
    l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus()
  })
  document.body.append(d)
  d.showModal()
  const r = d.getBoundingClientRect(), at = near?.getBoundingClientRect()
  d.style.left = `${at ? Math.max(8, Math.min(at.right - r.width, innerWidth - r.width - 8)) : (innerWidth - r.width) / 2}px`
  d.style.top = `${at ? Math.min(at.bottom + 4, innerHeight - r.height - 8) : (innerHeight - r.height) / 3}px`
}
