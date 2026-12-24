import type { App } from './app.ts'
import { fill, h, icon } from './dom.ts'
import { dayName, name as shown, t } from './lang.ts'
import * as dates from '../core/dates.ts'
import { quoteText } from '../core/journal.ts'
import * as doc from '../core/doc.ts'

/** 高さが中身に合う入力欄 */
export function grow(a: HTMLTextAreaElement): void {
  a.style.height = 'auto'
  const max = innerHeight * 0.4
  a.style.overflowY = a.scrollHeight + 2 > max ? 'auto' : 'hidden'
  a.style.height = `${Math.min(a.scrollHeight + 2, max)}px`
}
export async function filesOf(l: FileList | File[] | null | undefined): Promise<{ name: string; data: Uint8Array }[]> {
  return Promise.all([...(l ?? [])].map(async (f) => ({ name: f.name || 'file', data: new Uint8Array(await f.arrayBuffer()) })))
}

/** 「今日に書く」。どの画面にあっても、今日の一番下に入る */
export function composer(app: App): { el: HTMLElement; focus(): void } {
  const area = h('textarea', { rows: 1, placeholder: t('今日に書く'), 'aria-label': t('今日に書く') })
  area.value = app.state.draft ?? ''
  const reply = h('div', { class: 'reply' })
  let sending = false
  const send = async () => {
    const text = area.value
    if (sending || !/\S/.test(text)) return
    sending = true
    try {
      await app.send(text)
      // 送っている間に打った分は残す
      area.value = area.value.startsWith(text) ? area.value.slice(text.length) : area.value
      app.remember('draft', area.value)
      grow(area)
    } catch (e) {
      console.error(e)
      app.toast(t('書けませんでした。文はそのまま残しています'))
    } finally { sending = false }
  }
  area.addEventListener('input', () => { app.remember('draft', area.value); grow(area) })
  area.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || app.phone || e.shiftKey) return
    e.preventDefault()
    void send()
  })
  area.addEventListener('paste', async (e) => {
    const files = [...(e.clipboardData?.files ?? [])]
    if (!files.length || e.clipboardData?.types.includes('text/plain')) return
    e.preventDefault()
    await app.attach(await filesOf(files))
  })
  const pick = h('input', { type: 'file', multiple: true, hidden: true, onchange: async () => { await app.attach(await filesOf(pick.files)); pick.value = '' } })
  const showReply = () => {
    const r = app.reply
    reply.hidden = !r
    if (r) fill(reply, h('div', { class: 'to' }, h('small', null, t('{0}への返事', dates.kind(r.name) === 'day' ? dayName(r.name, false) : shown(r.name).main)), h('div', null, quoteText(doc.item(r.line)?.text ?? r.line))),
      h('button', { type: 'button', class: 'ic', 'aria-label': t('返事をやめる'), onclick: () => app.setReply(undefined) }, icon('close')))
  }
  app.onReply = () => { showReply(); if (app.reply) area.focus() }
  showReply()
  const el = h('form', { class: 'composer', onsubmit: (e: Event) => { e.preventDefault(); void send() } },
    h('div', { class: 'inner' }, reply, h('div', { class: 'bar' }, app.phone
      ? [
        h('button', { type: 'button', class: 'ic', 'aria-label': t('付ける'), onclick: () => pick.click() }, icon('clip')),
        h('button', { type: 'button', class: 'ic', 'aria-label': t('区切り'), onclick: () => void app.rule() }, icon('rule')),
      ] : [
        h('button', { type: 'button', class: 'btn tall', onclick: () => void app.rule() }, t('区切り')),
        h('button', { type: 'button', class: 'btn tall', onclick: () => pick.click() }, t('付ける')),
      ], area, app.phone && h('button', { type: 'submit', class: 'send', 'aria-label': t('送る') }, icon('up')), pick)))
  requestAnimationFrame(() => grow(area))
  return { el, focus: () => area.focus() }
}
