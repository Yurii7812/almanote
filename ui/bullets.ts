// 箇条書きの編集欄。中の文字は「字下げの空白＋文」で、「- 」は見た目だけ
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { EditorState, Prec, StateField, Transaction, type Range } from '@codemirror/state'
import { Decoration, EditorView, keymap, placeholder, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { DEPTH, INDENT } from '../core/doc.ts'
import { filled } from '../core/text.ts'
import { annotations, notes, plan, rows, setNotes, type Row } from './annot.ts'
import { h } from './dom.ts'

/** id = 目次の番号。raw = 箇条書きではない行（そのまま残す） */
export interface Line { depth: number; text: string; id?: number; raw?: boolean }

export class Dot extends WidgetType {
  constructor(readonly d: number) { super() }
  eq(o: Dot) { return o.d === this.d }
  toDOM() { return h('span', { class: `dot d${Math.min(this.d, 3)}`, 'aria-hidden': 'true' }, '•') }
}
class Hint extends WidgetType {
  constructor(readonly s: string) { super() }
  eq(o: Hint) { return o.s === this.s }
  toDOM() { return h('span', { class: 'hint', 'aria-hidden': 'true' }, this.s) }
}
const lead = (s: string) => /^ */.exec(s)![0].length
const depthOf = (s: string) => Math.min(Math.floor(lead(s) / 2), DEPTH - 1)

const look = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(v: EditorView) { this.decorations = this.make(v) }
  update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged || u.transactions.some((t) => t.effects.length)) this.decorations = this.make(u.view) }
  make(v: EditorView): DecorationSet {
    const out: Range<Decoration>[] = []
    const raw = new Set(v.state.field(notes).filter((n) => n.raw).map((n) => n.pos))
    for (const { from, to } of v.visibleRanges) {
      for (let p = from; p <= to;) {
        const l = v.state.doc.lineAt(p)
        if (!raw.has(l.from)) {
          const d = depthOf(l.text)
          out.push(Decoration.line({ class: 'cm-li', attributes: { style: `padding-left: ${1 + d * 1.5}rem` } }).range(l.from))
          out.push(d ? Decoration.replace({ widget: new Dot(d) }).range(l.from, l.from + d * 2) : Decoration.widget({ widget: new Dot(0), side: -1 }).range(l.from))
        }
        p = l.to + 1
      }
    }
    return Decoration.set(out, true)
  }
}, { decorations: (p) => p.decorations, provide: (p) => EditorView.atomicRanges.of((v) => v.plugin(p)?.decorations ?? Decoration.none) })

/** 字下げ。すぐ上の行より1段深い所まで */
export function indent(v: EditorView): boolean {
  const { from, empty } = v.state.selection.main
  const l = v.state.doc.lineAt(from)
  if (!empty || from !== l.from + depthOf(l.text) * 2) return false
  const above = l.number > 1 ? depthOf(v.state.doc.line(l.number - 1).text) : -1
  if (depthOf(l.text) < Math.min(above + 1, DEPTH - 1)) v.dispatch({ changes: { from: l.from, insert: INDENT }, selection: { anchor: from + 2 }, userEvent: 'input.indent' })
  return true
}
export function outdent(v: EditorView): boolean {
  const { from, empty } = v.state.selection.main
  const l = v.state.doc.lineAt(from), d = depthOf(l.text)
  if (!empty || d === 0 || from !== l.from + d * 2) return false
  v.dispatch({ changes: { from: l.from, to: l.from + 2 }, userEvent: 'delete.dedent' })
  return true
}

/** 目次の、ブロックの見出し。押すとそのブロックへ */
export interface Heads { all(): number[]; label(id: number): { time?: string; text: string }; pick(id: number): void }
/** ブロックの見出し：書いた時刻と、書き出しの言葉 */
export const head = (id: string | number, l: { time?: string; text: string }, now: boolean, pick: () => void): HTMLElement =>
  h('button', { type: 'button', tabindex: -1, class: 'blockhead', 'data-id': id, 'aria-current': now ? 'true' : undefined, onmousedown: (e: Event) => e.preventDefault(), onclick: pick }, l.time && h('time', null, l.time), h('span', null, l.text))
class Head extends WidgetType {
  readonly words: string
  constructor(readonly ids: number[], readonly now: number, readonly o: Heads) { super(); this.words = JSON.stringify(ids.map((i) => o.label(i))) }
  eq(x: Head) { return x.now === this.now && x.ids.join() === this.ids.join() && x.words === this.words }
  toDOM() {
    return h('div', { class: 'heads' }, this.ids.map((id) => head(id, this.o.label(id), id === this.now, () => this.o.pick(id))))
  }
  ignoreEvent() { return true }
}

export interface Bullets {
  el: HTMLElement
  view: EditorView
  get(): Line[]
  set(l: Line[]): void
  /** 番号 id の所に、書く行を用意してそこへ */
  goto(id: number): void
  focus(): void
  /** 見出しの「今ここ」を描き直す */
  heads(): void
  destroy(): void
}
export function bullets(o: { lines: Line[]; id?: () => number; heads?: Heads; label: string; hint?: string; change: () => void; keys?: { key: string; run: () => boolean; shift?: () => boolean }[] }): Bullets {
  const toRows = (l: Line[]): Row[] => (l.length ? l : [{ depth: 0, text: '', id: o.id?.() }]).map((x) => ({
    text: x.raw ? x.text : INDENT.repeat(x.depth) + x.text, raw: x.raw, head: x.id === undefined ? undefined : String(x.id), above: [],
  }))
  /** 行ごとの番号。印の無い行（今打った行）は、今のブロック */
  const ids = (s: EditorState): number[] => rows(s).map((r) => (r.head !== undefined ? +r.head : o.id?.() ?? 0))
  const headings = (s: EditorState): DecorationSet => {
    const H = o.heads!, all = H.all(), now = o.id?.() ?? 0, out: Range<Decoration>[] = []
    let done = 0
    ids(s).forEach((id, i) => {
      const to = all.indexOf(id) + 1
      if (to <= done) return
      out.push(Decoration.widget({ widget: new Head(all.slice(done, to), now, H), side: -2, block: true }).range(s.doc.line(i + 1).from))
      done = to
    })
    if (done < all.length) out.push(Decoration.widget({ widget: new Head(all.slice(done), now, H), side: 2, block: true }).range(s.doc.length))
    return Decoration.set(out, true)
  }
  const headField = StateField.define<DecorationSet>({
    create: headings,
    update: (d, tr) => (tr.docChanged || tr.effects.length ? headings(tr.state) : d),
    provide: (f) => EditorView.decorations.from(f),
  })
  const first = plan(toRows(o.lines))
  const view = new EditorView({
    state: EditorState.create({
      doc: first.text,
      extensions: [
        annotations, history(), look, o.heads ? headField : [], EditorView.lineWrapping,
        o.hint ? placeholder(o.hint) : [],
        // まだ何も書いていない所の1行目に、書く所だと分かるように
        o.hint ? EditorView.decorations.compute(['doc', notes], (s) => {
          if (!s.doc.length) return Decoration.none
          return Decoration.set(rows(s).flatMap((r, i) => (r.head !== undefined && !filled(r.text) ? [Decoration.widget({ widget: new Hint(o.hint!), side: 1 }).range(s.doc.line(i + 1).to)] : [])))
        }) : [],
        EditorView.contentAttributes.of({ 'aria-label': o.label, spellcheck: 'false' }),
        Prec.high(keymap.of([
          ...(o.keys ?? []).map((k) => ({ key: k.key, run: k.run, shift: k.shift })),
          { key: 'Backspace', run: outdent },
          { key: 'Enter', run: (v) => {
            const { from, to } = v.state.selection.main, l = v.state.doc.lineAt(from)
            const ind = INDENT.repeat(depthOf(l.text))
            if (from < l.from + ind.length) return false
            v.dispatch({ changes: { from, to, insert: `\n${ind}` }, selection: { anchor: from + 1 + ind.length }, scrollIntoView: true, userEvent: 'input' })
            return true
          } },
        ])),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.inputHandler.of((v, _f, _t, text) => (text === ' ' || text === '　') && indent(v)),
        // 貼った箇条書きは、印を外して段だけにする
        EditorView.clipboardInputFilter.of((t) => t.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/^([ \t　]*)(?:[-*+•・] ?)/, (_, i: string) => i.replace(/[\t　]/g, '  '))).join('\n')),
        // 別のブロックの箇条書きへ動いたら、左もそのブロックにする
        EditorView.updateListener.of((u) => {
          if (!o.heads || !u.selectionSet || u.docChanged || !u.transactions.some((x) => x.isUserEvent('select'))) return
          const id = ids(u.state)[u.state.doc.lineAt(u.state.selection.main.head).number - 1]
          if (id && id !== o.id?.() && o.heads.all().includes(id)) o.heads.pick(-id)
        }),
        EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.some((x) => x.annotation(Transaction.remote))) o.change() }),
      ],
    }),
  })
  view.dispatch({ effects: setNotes.of(first.notes) })
  const get = (): Line[] => {
    let id: number | undefined
    return rows(view.state).map((r) => {
      if (r.head !== undefined) id = +r.head
      if (r.raw) return { depth: 0, text: r.text, raw: true, id }
      const d = depthOf(r.text)
      return { depth: d, text: r.text.slice(d * 2), id: r.head !== undefined ? id : o.id ? o.id() : undefined }
    })
  }
  const set = (l: Line[]) => {
    const p = plan(toRows(l)), old = view.state.doc.toString()
    if (old === p.text) { view.dispatch({ effects: setNotes.of(p.notes) }); return }
    // 変わった所だけを入れ替えて、書いている場所を動かさない
    let a = 0, b = 0
    while (a < old.length && a < p.text.length && old[a] === p.text[a]) a++
    while (b < old.length - a && b < p.text.length - a && old[old.length - 1 - b] === p.text[p.text.length - 1 - b]) b++
    view.dispatch({ changes: { from: a, to: old.length - b, insert: p.text.slice(a, p.text.length - b) }, effects: setNotes.of(p.notes), annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] })
  }
  return {
    el: view.dom, view, get, set,
    goto(id) {
      const list = get().filter((x) => x.raw || filled(x.text))
      let at = -1
      list.forEach((x, i) => { if ((x.id ?? 0) <= id && !x.raw) at = i })
      if (at < 0 || list[at].id !== id) list.splice(++at, 0, { depth: 0, text: '', id })
      set(list)
      view.dispatch({ selection: { anchor: view.state.doc.line(at + 1).to }, scrollIntoView: true })
    },
    focus: () => view.focus(),
    heads: () => view.dispatch({ effects: setNotes.of(view.state.field(notes)) }),
    destroy: () => view.destroy(),
  }
}
/** 箇条書きの行 ⇔ ファイルの行（週から上） */
export function fromBody(lines: string[]): Line[] {
  return lines.map((l) => {
    const m = /^((?:  ){0,3})- (.*)$/.exec(l)
    return m ? { depth: m[1].length / 2, text: m[2] } : { depth: 0, text: l, raw: true }
  })
}
export function toBody(lines: Line[]): string[] {
  const out = lines.filter((l) => l.raw || filled(l.text)).map((l) => (l.raw ? l.text : `${INDENT.repeat(l.depth)}- ${l.text}`))
  while (out.length && !filled(out[out.length - 1])) out.pop()
  return out
}
