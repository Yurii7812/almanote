import tocManual from '../docs/manuals/toc.md'
import writingManual from '../docs/manuals/writing.md'
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import type { Manual } from '../core/host.ts'
import * as J from '../core/journal.ts'
import { prompt, read } from '../core/toc.ts'
import type { Change } from '../core/store.ts'
import type { App, Place, View } from './app.ts'
import { popup } from './day.ts'
import { fill, h } from './dom.ts'
import { iconButton } from './head.ts'
import { t } from './lang.ts'

export const FIRST: Record<Manual, string> = { toc: tocManual, writing: writingManual }
const APPS: [string, string][] = [
  ['Claude', 'https://claude.ai/new'], ['ChatGPT', 'https://chatgpt.com/'], ['Gemini', 'https://gemini.google.com/app'],
]

/** マニュアルを見て、その場で直す */
function manualEditor(app: App, m: Manual): { area: HTMLTextAreaElement; reset: HTMLElement; load(): Promise<void>; flush(): Promise<void> } {
  const area = h('textarea', { class: 'manual', 'aria-label': m === 'toc' ? t('目次のマニュアル') : t('書き方のマニュアル'), spellcheck: 'false' })
  let was = '', timer: ReturnType<typeof setTimeout> | undefined
  const flush = async () => { clearTimeout(timer); if (area.value !== was) { was = area.value; await app.host.saveManual(m, was) } }
  area.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => void flush(), 500) })
  const reset = h('button', { type: 'button', class: 'btn', onclick: async () => {
    const old = area.value
    if (old === FIRST[m]) return
    area.value = was = FIRST[m]
    await app.host.saveManual(m, null)
    app.toast(t('初めの形に戻しました'), t('戻す'), async () => { area.value = was = old; await app.host.saveManual(m, old) })
  } }, t('初めに戻す'))
  return { area, reset, flush, async load() { area.value = was = await app.host.manual(m) ?? FIRST[m] } }
}
export async function manualView(app: App, p: Extract<Place, { v: 'manual' }>): Promise<View> {
  const m = manualEditor(app, p.m)
  await m.load()
  const leave = () => void app.back()
  return {
    el: h('div', { class: 'screen' }, h('header', { class: 'top' }, iconButton('back', t('戻る'), leave), h('h1', { class: 'grow' }, p.m === 'toc' ? t('目次のマニュアル') : t('書き方のマニュアル')), m.reset), h('main', { class: 'manualbox' }, m.area)),
    flush: m.flush, key(e) { if (e.key === 'Escape') { leave(); return true } return false },
  }
}

export async function aiView(app: App, p: Extract<Place, { v: 'ai' }>): Promise<View> {
  const { name } = p
  const m = manualEditor(app, 'toc')
  await m.load()
  const note = h('p', { class: 'note', role: 'status' })
  const undoBox = h('span')
  // 前の目次。戻せるように、アプリを閉じても覚えておく
  const KEY = `toc-${name}`
  const showUndo = () => fill(undoBox, app.state[KEY] !== undefined && h('button', { type: 'button', class: 'btn', onclick: async () => {
    const old = JSON.parse(app.state[KEY]) as doc.Item[]
    await app.store.editDay(name, (e) => J.withLines(e, (l) => doc.setToc(l, old)))
    app.remember(KEY, '')
    showUndo()
    note.textContent = t('前の目次に戻しました')
  } }, t('前の目次に戻す')))
  const copy = async () => {
    await m.flush()
    let text = ''
    if (await app.store.read(name) !== null) await app.store.editDay(name, (e) => { const x = J.marked(e, app.settings.lines); text = prompt(m.area.value, x.map((y) => y.t)); return x })
    await app.host.copy(text)
    note.textContent = t('コピーしました')
  }
  const apply = async (answer: string) => {
    let n = 0, before: doc.Item[] = [], c: Change | undefined
    const raw = await app.store.read(name)
    if (raw !== null) c = await app.store.editDay(name, (e) => J.withLines(e, (l) => {
      const items = read(answer, l)
      n = items.length
      before = doc.parse(l).items.map(({ id, ind, text }) => ({ id, ind, text }))
      return n ? doc.setToc(l, items) : l
    }))
    if (!n || !c) { note.textContent = t('目次が見つかりませんでした。返事を全部コピーしてください'); return }
    app.remember(KEY, JSON.stringify(before))
    note.textContent = t('目次を新しくしました（{0}行）', n)
    showUndo()
  }
  const openApp = (e: MouseEvent) => {
    const go = (a: [string, string]) => { void app.set({ ai: a[0] }).then(() => paint()); void app.host.openUrl(a[1]) }
    const now = APPS.find((x) => x[0] === app.settings.ai)
    if (now) go(now)
    else popup(e.clientX, e.clientY, APPS.map((a) => [a[0], () => go(a)]))
  }
  const which = h('span', { class: 'which' })
  const paint = () => fill(which, app.settings.ai && h('button', { type: 'button', class: 'txtbtn', onclick: (e: MouseEvent) => popup(e.clientX, e.clientY, APPS.map((a) => [a[0], () => void app.set({ ai: a[0] }).then(paint)])) }, `${app.settings.ai} ▾`))
  paint()
  showUndo()
  const step = (n: number, title: string, text: string, ...buttons: (Node | false)[]) => h('section', { class: 'step' }, h('div', { class: 'num' }, String(n)), h('div', { class: 'grow' }, h('h2', null, title), h('p', null, text), h('div', { class: 'btns' }, ...buttons)))
  const steps = h('div', { class: 'steps3' },
    step(1, t('コピーする'), name === dates.today() ? t('目次のマニュアルと、今日のジャーナル全部が入ります。') : t('目次のマニュアルと、この日のジャーナル全部が入ります。'), h('button', { type: 'button', class: 'btn dark tall', onclick: () => void copy() }, t('コピーする'))),
    step(2, t('AIに貼って、返事をコピー'), t('Claude、ChatGPT、Gemini など、どれでも使えます。'), h('button', { type: 'button', class: 'btn tall', onclick: openApp }, t('AIのアプリを開く')), which),
    step(3, t('貼り付ける'), t('この日の目次が、全部新しくなります。前の目次には戻せます。'), h('button', { type: 'button', class: 'btn tall', onclick: async () => apply(await app.host.paste()) }, t('貼り付ける')), undoBox), note,
    app.phone && h('button', { type: 'button', class: 'linkbtn', onclick: () => void app.go({ v: 'manual', m: 'toc' }) }, t('目次のマニュアルを見る・直す')))
  const leave = () => void app.back()
  const el = h('div', { class: 'screen ai' },
    app.phone ? h('header', { class: 'top' }, iconButton('back', t('戻る'), leave), h('h1', null, t('AIで目次を作る')))
      : h('header', { class: 'top' }, h('h1', { class: 'grow' }, t('AIで目次を作る')), h('button', { type: 'button', class: 'btn', onclick: leave }, t('閉じる'))),
    h('main', { class: app.phone ? 'scroll' : 'two' }, steps, !app.phone && h('section', { class: 'side' }, h('div', { class: 'ctxhead' }, h('span', { class: 'grow' }, t('目次のマニュアル')), m.reset), m.area)))
  el.addEventListener('paste', (e) => {
    if ((e.target as HTMLElement).closest('textarea')) return
    const x = e.clipboardData?.getData('text/plain')
    if (x) { e.preventDefault(); void apply(x) }
  })
  return { el, flush: m.flush, key(e) { if (e.key === 'Escape') { leave(); return true } return false } }
}
