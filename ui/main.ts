import * as dates from '../core/dates.ts'
import type { Host } from '../core/host.ts'
import { aiView, manualView } from './ai.ts'
import { App } from './app.ts'
import { dayView } from './day.ts'
import { t } from './lang.ts'
import { asked, pairView } from './pair.ts'
import { first } from './practice.ts'
import { searchView } from './search.ts'
import { settingsView } from './settings.ts'
import { sumView } from './sum.ts'
import { upperView } from './upper.ts'
import { rescue, webView } from './web.ts'

declare global { interface Window { host: Host & { onClose?(f: () => Promise<void>): void }; app: App } }

const app = new App(window.host, document.getElementById('app')!, { day: dayView, upper: upperView, sum: sumView, search: searchView, settings: settingsView, ai: aiView, manual: manualView, pair: pairView, web: webView })
window.app = app
// 編集欄のキーより先に見る
addEventListener('keydown', (e) => { if (!document.querySelector('dialog[open]') && app.key(e)) { e.preventDefault(); e.stopPropagation() } }, true)
addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return
  if (app.view?.key?.(e)) return e.preventDefault()
  // Esc：一つ前へ。Vim のキーを使う時の Esc は、Vim のもの
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return
  if (app.settings.vim && (e.target as HTMLElement).closest?.('.page')) return
  if (app.reply) app.setReply(undefined)
  else if (app.canBack) void app.back()
})
addEventListener('unhandledrejection', (e) => { console.error(e.reason); app.toast(t('うまくいきませんでした: {0}', String((e.reason as Error)?.message ?? e.reason))) })
// 幅が変わって並びが変わる時は、描き直す
let narrow = app.phone
addEventListener('resize', () => { if (app.phone !== narrow) { narrow = app.phone; void app.show(app.here) } })
window.host.onClose?.(async () => { try { await app.view?.leave?.() } finally { await app.flush() } })
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void app.flush().then(() => app.sync?.now())
  else {
    app.sync?.soon(0)
    // スマホで裏から戻った時に日付が変わっていたら、開き直した時と同じ
    if (app.host.platform === 'android' && app.writing !== dates.today()) void app.today()
  }
})
app.host.onAsked?.(() => void asked(app))
void app.load().then(() => rescue(app)).catch((e) => console.error(e)).then(() => app.today()).then(() => { app.sync?.soon(0); void asked(app).then(() => first(app)) })
