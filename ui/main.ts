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

declare global { interface Window { host: Host & { onClose?(f: () => Promise<void>): void }; app: App } }

const app = new App(window.host, document.getElementById('app')!, { day: dayView, upper: upperView, sum: sumView, search: searchView, settings: settingsView, ai: aiView, manual: manualView, pair: pairView })
window.app = app
// 編集欄のキーより先に見る
addEventListener('keydown', (e) => { if (!document.querySelector('dialog[open]') && app.key(e)) { e.preventDefault(); e.stopPropagation() } }, true)
addEventListener('keydown', (e) => { if (!document.querySelector('dialog[open]') && app.view?.key?.(e)) e.preventDefault() })
addEventListener('unhandledrejection', (e) => { console.error(e.reason); app.toast(t('うまくいきませんでした: {0}', String((e.reason as Error)?.message ?? e.reason))) })
// 幅が変わって並びが変わる時は、描き直す
let narrow = app.phone
addEventListener('resize', () => { if (app.phone !== narrow) { narrow = app.phone; void app.show(app.here) } })
window.host.onClose?.(() => app.flush())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void app.flush().then(() => app.sync?.now())
  else {
    app.sync?.soon(0)
    // スマホで裏から戻った時に日付が変わっていたら、開き直した時と同じ
    if (app.host.platform === 'android' && app.writing !== dates.today()) void app.today()
  }
})
app.host.onAsked?.(() => void asked(app))
void app.load().then(() => app.today()).then(() => { app.sync?.soon(0); void asked(app).then(() => first(app)) })
