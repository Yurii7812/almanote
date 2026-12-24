import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import * as J from '../core/journal.ts'
import { searchFile, terms, type Hit } from '../core/search.ts'
import * as stamp from '../core/stamp.ts'
import { toLines } from '../core/text.ts'
import type { App, View } from './app.ts'
import { composer } from './composer.ts'
import { fill, h, icon } from './dom.ts'
import { iconButton } from './head.ts'
import { dayName, name as shown, t } from './lang.ts'
import { body, hit } from './render.ts'

const MAX = 300
export async function searchView(app: App): Promise<View> {
  const S = app.search, linking = app.linking
  const files = new Map<string, string[]>()
  let order: string[] = []
  const load = async () => {
    order = await app.store.names()
    files.clear()
    await Promise.all(order.map(async (n) => { const r = await app.store.read(n); if (r !== null) files.set(n, linking && dates.kind(n) === 'day' ? stamp.join(J.marked(stamp.parse(toLines(r)), app.settings.lines)) : toLines(r)) }))
    // 新しい順。週や月は、その終わりの日の所に並べる
    order = order.filter((n) => files.has(n)).sort((a, b) => dates.lastDay(b).localeCompare(dates.lastDay(a)) || a.length - b.length)
  }
  let hits: Hit[] = [], total = 0
  const input = h('input', { type: 'search', 'aria-label': t('検索'), placeholder: t('検索'), enterkeyhint: 'search' })
  input.value = S.q
  const count = h('p', { class: 'count', role: 'status' }), list = h('div', { class: 'hits' }), side = h('section', { class: 'context', 'aria-label': t('前後の文') })
  const tabs = h('nav', { class: 'tabs' })
  const when = (x: Hit) => {
    const n = shown(x.name)
    if (dates.kind(x.name) !== 'day') return `${n.main}${t('（まとめ）')}`
    if (x.sum) return `${dayName(x.name, false)}${t('（まとめ）')}`
    return `${dayName(x.name, false)}${x.time ? ` ${+x.time.slice(11, 13)}:${x.time.slice(14, 16)}` : ''}`
  }
  const open = async (x: Hit) => {
    if (linking) {
      if (x.block !== undefined) {
        await app.store.editDay(x.name, (e) => { const l = J.marked(e, app.settings.lines, x.block); return l.length === e.length ? e : l }); // 目印は、リンクする所までしか付けない
        linking.text = `[${x.name}(${x.block})](${x.name}.md#${x.block})`; app.linking = linking; void app.back() }
      return
    }
    S.top = list.scrollTop
    void app.go(dates.kind(x.name) === 'day' ? (x.sum && x.block !== undefined ? { v: 'day', name: x.name, id: String(x.block) } : { v: 'day', name: x.name, at: x.at }) : { v: 'upper', name: x.name, focus: x.section })
  }
  const answer = (x: Hit) => { const e = stamp.split(files.get(x.name)![x.at]); app.setReply({ name: x.name, at: x.at, line: e.t, time: e.c }) }
  const words = () => terms(S.q)
  const pick = (i: number) => {
    S.pick = i
    list.querySelectorAll('.hit').forEach((el, k) => el.setAttribute('aria-current', String(k === i)))
    const x = hits[i]
    if (app.phone) return
    if (!x) { fill(side); return }
    const l = files.get(x.name)!.map((s) => stamp.split(s).t)
    let from = Math.max(doc.head(l).last, x.at - 12), to = Math.min(l.length, x.at + 24)
    if (x.block !== undefined && !x.sum) { const b = doc.blocks(l).find((y) => y.id === x.block); if (b) { from = b.from; to = b.to } }
    if (x.section) { const s = doc.sections(l).find((y) => y.name === x.section); if (s) { from = s.at + 1; to = s.end } }
    const text = body(l.slice(from, to), app.links, from, words())
    fill(side, h('div', { class: 'ctxhead' }, h('span', { class: 'grow' }, `${x.name}${x.block !== undefined ? `(${x.block})` : ''}`),
      !linking && iconButton('reply', t('返事を書く'), () => answer(x)),
      linking ? h('button', { type: 'button', class: 'btn', onclick: () => void open(x) }, t('リンクを入れる')) : iconButton('next', dates.kind(x.name) === 'day' ? t('この日を開く') : t('開く'), () => void open(x))), h('div', { class: 'ctx' }, text))
    side.querySelector(`[data-i="${x.at}"]`)?.scrollIntoView({ block: 'center' })
    list.children[i]?.scrollIntoView({ block: 'nearest' })
  }
  const run = () => {
    const w = words()
    hits = []; total = 0
    for (const n of w.length ? order : []) {
      const r = searchFile(n, files.get(n)!, w, S.scope).filter((x) => !linking || x.block !== undefined)
      total += r.length
      if (hits.length < MAX) hits.push(...r.slice(0, MAX - hits.length))
    }
    count.textContent = !w.length ? '' : total ? t('{0}件。新しい順', total) : t('見つかりませんでした')
    fill(list, hits.map((x, i) => h('div', { class: 'hit', onclick: () => (app.phone ? void open(x) : pick(i)), ondblclick: () => void open(x) },
      h('div', { class: 'grow' }, h('small', null, when(x)), h('div', null, hit(x.text, w))),
      app.phone && h('button', { type: 'button', class: 'ic', 'aria-label': t('返事'), onclick: (e: Event) => { e.stopPropagation(); answer(x) } }, icon('reply')))))
    pick(Math.min(S.pick, Math.max(0, hits.length - 1)))
  }
  const SCOPES = [['all', 'すべて'], ['journal', 'ジャーナル'], ['sum', 'まとめ']] as const
  const paintTabs = () => fill(tabs, SCOPES.map(([v, l]) => h('button', { type: 'button', 'aria-current': v === S.scope ? 'page' : undefined, onclick: () => { S.scope = v; S.pick = 0; paintTabs(); run() } }, t(l))))
  paintTabs()
  input.addEventListener('input', () => { S.q = input.value; S.pick = 0; S.top = 0; run() })
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pick(Math.max(0, Math.min(hits.length - 1, S.pick + (e.key === 'ArrowDown' ? 1 : -1)))) }
    if (e.key === 'Enter' && hits[S.pick]) { e.preventDefault(); if (app.phone) input.blur(); else void open(hits[S.pick]) }
  })
  await load()
  const leave = () => { app.linking = linking && { name: linking.name, pos: linking.pos }; void app.leave() }
  const bar = linking ? undefined : composer(app)
  const el = h('div', { class: 'screen search' },
    h('header', { class: 'top' }, iconButton('back', t('戻る'), leave), !app.phone && h('h1', null, t('検索')), input, !app.phone && tabs),
    app.phone && tabs, h('main', { class: 'two' }, h('div', { class: 'left' }, count, list), !app.phone && side), bar?.el)
  run()
  return {
    el,
    refresh: async () => { await load(); run() },
    shown() { list.scrollTop = S.top; input.focus(); input.select() },
    key(e) { if (e.key === 'Escape' && !e.isComposing) { leave(); return true } return false },
  }
}
