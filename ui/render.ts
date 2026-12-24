// md の行を、読む形にする。印（目印・時刻・番号）は見せない
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import { quoteOf, type Quote } from '../core/journal.ts'
import { filled } from '../core/text.ts'
import { h } from './dom.ts'
import { name as shown } from './lang.ts'

export interface Links { url(file: string): string; open(target: string): void }
export const COLORS = 4
export function bullet(depth: number, ...kids: (Node | string)[]): HTMLElement {
  return h('div', { class: `li d${Math.min(depth, COLORS - 1)}`, style: { paddingLeft: `${depth * 1.5}rem` } }, h('span', { class: 'dot', 'aria-hidden': true }, '•'), h('span', { class: 'txt' }, ...kids))
}
export function quoteDate(q: Quote): string {
  const n = shown(q.name)
  return dates.kind(q.name) === 'day' ? n.main.replace(/（.）$/, '') : n.main
}

/** 文の中のリンク・画像・URL */
export function inline(text: string, l: Links, mark?: string[]): (Node | string)[] {
  const out: (Node | string)[] = []
  const re = /!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>「」（）]+)/g
  let at = 0
  const plain = (s: string) => { out.push(...(mark ? hit(s, mark) : s ? [s] : [])) }
  for (const m of text.matchAll(re)) {
    plain(text.slice(at, m.index))
    at = m.index + m[0].length
    if (m[2] !== undefined) out.push(image(m[2], m[1], l))
    else {
      const to = m[4] ?? m[5]
      out.push(h('a', { href: '#', title: /^https?:/.test(to) ? to : undefined, onclick: (e: Event) => { e.preventDefault(); e.stopPropagation(); l.open(to) } }, m[3] ?? m[5]))
    }
  }
  plain(text.slice(at))
  return out
}
function image(src: string, alt: string, l: Links): Node {
  const f = /^attachments\/([^/]+)$/.exec(src)?.[1]
  if (!f && !/^https:/.test(src)) return document.createTextNode(alt || src)
  const img = h('img', { src: f ? l.url(f) : src, alt: alt || (f ?? ''), loading: 'lazy', draggable: 'false' })
  img.addEventListener('click', (e) => { e.stopPropagation(); zoom(img.src) })
  img.addEventListener('error', () => img.replaceWith(h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); l.open(src) } }, f ?? src)))
  return img
}
function zoom(src: string): void {
  const d = h('dialog', { class: 'zoom', onclick: () => d.close(), onclose: () => d.remove() }, h('img', { src }))
  document.body.append(d)
  d.showModal()
}
/** 当たった所に印 */
export function hit(s: string, words: string[]): (Node | string)[] {
  const low = s.toLowerCase()
  if (low.length !== s.length) return [s]
  const out: (Node | string)[] = []
  let at = 0
  while (at < s.length) {
    let next = -1, len = 0
    for (const w of words) { const i = low.indexOf(w, at); if (i >= 0 && (next < 0 || i < next || (i === next && w.length > len))) { next = i; len = w.length } }
    if (next < 0) break
    if (next > at) out.push(s.slice(at, next))
    out.push(h('mark', null, s.slice(next, next + len)))
    at = next + len
  }
  if (at < s.length) out.push(s.slice(at))
  return out
}

/** 1行。data-i は、渡した行の番号 */
export function line(text: string, l: Links, i: number, mark?: string[]): HTMLElement {
  const b = doc.item(text) ?? (/^([ \t]*)[-*+] (.*)$/.exec(text) ? { ind: RegExp.$1, text: RegExp.$2 } : undefined)
  let el: HTMLElement
  if (b) el = bullet(Math.floor(b.ind.replace(/\t/g, '  ').length / 2), ...inline(b.text, l, mark))
  else {
    const head = /^(#+) (.*)$/.exec(text), quote = /^[ \t]*>[> ]?(.*)$/.exec(text)
    el = h('div', { class: head ? 'ln head' : quote ? 'ln cite' : 'ln' }, ...inline(head ? head[2] : quote ? quote[1] : text, l, mark))
  }
  el.dataset.i = String(i)
  return el
}

/** 何行かを、読む形に。i0 は最初の行の番号 */
export function body(lines: string[], l: Links, i0 = 0, mark?: string[]): HTMLElement[] {
  const out: HTMLElement[] = []
  let fence = false
  lines.forEach((t, k) => {
    const i = i0 + k
    if (/^ {0,3}(```|~~~)/.test(t)) { fence = !fence; return }
    if (fence) { out.push(h('div', { class: 'ln code', 'data-i': i }, t || ' ')); return }
    if (doc.isMark(t)) return
    if (!filled(t)) { if (out.length && !out[out.length - 1].matches('.gap,hr')) out.push(h('div', { class: 'gap', 'data-i': i })); return }
    if (doc.isRule(t)) { if (out.length && out[out.length - 1].matches('.gap')) out.pop(); out.push(h('hr', { 'data-i': i })); return }
    const q = quoteOf(t)
    if (q) { out.push(h('div', { class: 'ln ref', 'data-i': i }, `${quoteDate(q)}　${q.text}`)); return }
    out.push(line(t.replace(/<a id="r?\d+"><\/a>/g, ''), l, i, mark))
  })
  while (out.length && out[out.length - 1].matches('.gap')) out.pop()
  return out
}
