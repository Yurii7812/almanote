// 日を1枚のまま書き換える形。見えない印（時刻・目印・目次の番号）は、文字とは別に持つ
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands'
import { EditorSelection, EditorState, Prec, Transaction, type Range } from '@codemirror/state'
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { Vim, vim } from '@replit/codemirror-vim'
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import { mergeFile } from '../core/merge.ts'
import * as stamp from '../core/stamp.ts'
import { filled, toLines, toText } from '../core/text.ts'
import { joinLines, splitLines, wanting } from '../core/punct.ts'
import { wrap } from '../core/wrap.ts'
import { annotations, plan, rows, setNotes, type Row } from './annot.ts'
import type { App, View } from './app.ts'
import { Dot } from './bullets.ts'
import { filesOf } from './composer.ts'
import { h } from './dom.ts'
import { t } from './lang.ts'
import { quick } from './quick.ts'

class Picture extends WidgetType {
  constructor(readonly src: string) { super() }
  eq(o: Picture) { return o.src === this.src }
  toDOM() { return h('img', { src: this.src, alt: '' }) }
}
const PREFIX = /^([ \t]*- \[\d+\]\(#\d+\) ?)/

/** ファイルの行（時刻は外してある）→ 見せる行と印 */
function toRows(lines: string[]): Row[] {
  const j = lines.indexOf(doc.JOURNAL)
  const out: Row[] = []
  let above: string[] = []
  lines.forEach((l, i) => {
    if (i > j && j >= 0 && doc.isMark(l)) { above.push(l); return }
    const m = i < j ? PREFIX.exec(l) : null
    // 番号だけを隠して、「- 」は字のまま残す
    if (m) { const it = doc.item(l)!; out.push({ text: `${it.ind}- ${l.slice(m[1].length)}`, head: m[1].slice(it.ind.length + 2), above }) }
    else out.push({ text: l, above })
    above = []
  })
  if (above.length) out.push({ text: '', above, raw: true })
  return out
}
function fromRows(list: Row[]): string[] {
  const out: string[] = []
  const j = list.findIndex((r) => r.text === doc.JOURNAL)
  const toc = list.findIndex((r) => r.text === doc.TOC)
  let id = '[1](#1) '
  list.forEach((r, i) => {
    out.push(...r.above)
    if (r.raw && r.text === '' && i === list.length - 1 && r.above.length) return
    const b = i < j && i > toc && toc >= 0 ? /^([ \t]*)- (.*)$/.exec(r.text) : null
    if (r.head !== undefined && b) id = r.head
    if (b) { if (filled(b[2])) out.push(`${b[1]}- ${r.head ?? id}${b[2]}`) } else out.push(r.text)
  })
  return out
}

export async function page(app: App, name: string, at: { id?: string; at?: number; spot?: unknown }): Promise<View> {
  let base = await app.store.read(name)
  const gone: stamp.Gone = new Map()
  let yaml: string[] = []
  const split = (raw: string) => {
    const l = stamp.texts(stamp.parse(toLines(raw)))
    const y = doc.head(l).yaml
    yaml = l.slice(0, y)
    return toRows(l.slice(y))
  }
  const fresh = () => toText(doc.newDay(name))
  const first = plan(split(base ?? fresh()))

  const go = (to: string) => void app.openLink(to)
  const deco = (v: EditorView): DecorationSet => {
    const out: Range<Decoration>[] = []
    const cur = v.state.selection.main
    const touch = (a: number, b: number) => v.hasFocus && cur.from <= b && cur.to >= a
    const total = v.state.doc.toString().indexOf(`\n${doc.JOURNAL}\n`)
    for (const { from, to } of v.visibleRanges) {
      for (let p = from; p <= to;) {
        const l = v.state.doc.lineAt(p), x = l.text
        const b = /^([ \t]*)- /.exec(x)
        if (/^#+ /.test(x)) out.push(Decoration.line({ class: 'pg-head' }).range(l.from))
        else if (doc.isRule(x)) out.push(Decoration.line({ class: 'pg-rule' }).range(l.from))
        else if (b) {
          const d = Math.min(Math.floor(b[1].replace(/\t/g, '  ').length / 2), 3)
          out.push(Decoration.line({ class: 'cm-li', attributes: { style: `padding-left: ${1 + d * 1.5}rem` } }).range(l.from))
          out.push(Decoration.replace({ widget: new Dot(d) }).range(l.from, l.from + b[0].length))
        }
        const img = /^[ \t]*!\[[^\]]*\]\(attachments\/([^)/]+)\)[ \t]*$/.exec(x)
        if (img && /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(img[1]) && l.from >= total) {
          if (!touch(l.from, l.to)) out.push(Decoration.replace({ widget: new Picture(app.host.attachUrl(img[1])) }).range(l.from, l.to))
        } else for (const m of x.matchAll(/!?\[([^\]]+)\]\(([^)\s]+)\)/g)) {
          const a = l.from + m.index, e = a + m[0].length, s = a + m[0].indexOf('[') + 1
          if (touch(a, e)) continue
          out.push(Decoration.replace({}).range(a, s), Decoration.mark({ class: 'pg-link', attributes: { 'data-to': m[2] } }).range(s, s + m[1].length), Decoration.replace({}).range(s + m[1].length, e))
        }
        p = l.to + 1
      }
    }
    return Decoration.set(out, true)
  }
  const look = ViewPlugin.fromClass(class {
    decorations: DecorationSet
    constructor(v: EditorView) { this.decorations = deco(v) }
    update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged) this.decorations = deco(u.view) }
  }, { decorations: (p) => p.decorations })

  /** ジャーナルに長い文（音声入力など）を貼ったら、読みやすい所で改行する。1回戻すと、元の1行になる */
  const spoken = (text: string): boolean => {
    const { from, to } = view.state.selection.main, l = view.state.doc.lineAt(from)
    const j = view.state.doc.toString().indexOf(`${doc.JOURNAL}\n`)
    if (j < 0 || from <= j + doc.JOURNAL.length || /^[ \t]*(?:[-*+>#|]|\d+[.)] )/.test(l.text)) return false
    const old = text.replace(/\r\n?/g, '\n')
    const shape = (s: string) => app.settings.wrap ? wrap(s) : s
    const tool = app.settings.punct && !!app.host.punct
    const punct = tool && wanting(old, app.settings.wrap)
    // 句読点は足りていれば、1文1行に整えるだけ
    const tidied = tool && app.settings.wrap && old.length > 40 ? splitLines(joinLines(old)) : old
    const next = tidied !== old ? tidied : shape(old)
    if (!punct && next === old) return false
    const put = (a: number, b: number, insert: string) => view.dispatch({ changes: { from: a, to: b, insert }, selection: { anchor: a + insert.length }, scrollIntoView: true, userEvent: 'input.paste', annotations: isolateHistory.of('full') })
    put(from, to, old)
    if (!punct) { put(from, from + old.length, next); return true }
    // 句読点は後から。その間に直されていたら、触らない
    void app.punct(old).then((dotted) => {
      const out = dotted ?? shape(old)
      if (out !== old && view.state.sliceDoc(from, from + old.length) === old) put(from, from + old.length, out)
    })
    return true
  }

  const useVim = app.settings.vim
  const inToc = (s: EditorState, pos: number) => { const x = s.doc.toString(); const a = x.indexOf(`${doc.TOC}\n`), b = x.indexOf(`${doc.JOURNAL}`); return a >= 0 && pos > a && pos < b }
  const view = new EditorView({
    state: EditorState.create({
      doc: first.text,
      extensions: [
        useVim ? vim() : [],
        annotations, history(), look, EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': name, spellcheck: 'false' }),
        Prec.high(keymap.of([
          { key: 'Enter', run: (v) => {
            if (useVim && !(v as unknown as { cm?: { state: { vim?: { insertMode?: boolean } } } }).cm?.state.vim?.insertMode) return false
            const { from, to } = v.state.selection.main, l = v.state.doc.lineAt(from), b = /^([ \t]*- )(.*)$/.exec(l.text)
            if (!b || from < l.from + b[1].length || (!filled(b[2]) && !inToc(v.state, from))) return false
            v.dispatch({ changes: { from, to, insert: `\n${b[1]}` }, selection: { anchor: from + 1 + b[1].length }, scrollIntoView: true, userEvent: 'input' })
            return true
          } },
          { key: 'Backspace', run: (v) => {
            const { from, empty } = v.state.selection.main, l = v.state.doc.lineAt(from), b = /^([ \t]*)- /.exec(l.text)
            if (!empty || !b || from !== l.from + b[0].length || !b[1].startsWith('  ')) return false
            v.dispatch({ changes: { from: l.from, to: l.from + 2 }, userEvent: 'delete.dedent' })
            return true
          } },
        ])),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.inputHandler.of((v, from, _to, x) => {
          if (x !== ' ' && x !== '　') return false
          const l = v.state.doc.lineAt(from), b = /^([ \t]*)- /.exec(l.text)
          if (!b || from !== l.from + b[0].length) return false
          const up = l.number > 1 ? /^([ \t]*)- /.exec(v.state.doc.line(l.number - 1).text) : null
          if (up && b[1].length <= up[1].length && b[1].length < (doc.DEPTH - 1) * 2) v.dispatch({ changes: { from: l.from, insert: doc.INDENT }, selection: { anchor: from + 2 }, userEvent: 'input.indent' })
          return true
        }),
        EditorView.domEventHandlers({
          mousedown(e) {
            const to = (e.target as HTMLElement).closest?.('.pg-link')?.getAttribute('data-to')
            if (!to || e.button !== 0) return false
            e.preventDefault()
            go(to)
            return true
          },
          paste(e) {
            const files = [...(e.clipboardData?.files ?? [])]
            if (!files.length || e.clipboardData?.types.includes('text/plain')) return spoken(e.clipboardData?.getData('text/plain') ?? '')
            e.preventDefault()
            void filesOf(files).then(put)
            return true
          },
          drop(e) {
            if (!e.dataTransfer?.files.length) return false
            e.preventDefault()
            void filesOf(e.dataTransfer.files).then(put)
            return true
          },
        }),
        EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.some((x) => x.annotation(Transaction.remote))) later() }),
      ],
    }),
  })
  view.dispatch({ effects: setNotes.of(first.notes) })
  /** 添付を、カーソルの行の下に */
  const put = async (files: { name: string; data: Uint8Array }[]) => {
    for (const f of files) {
      const as = await app.host.attach(f.name, f.data)
      const x = /\.(png|jpe?g|gif|webp|bmp|avif|heic|svg|tiff?)$/i.test(as) ? `![](attachments/${as})` : `[${f.name.replace(/[[\]]/g, '_')}](attachments/${as})`
      const l = view.state.doc.lineAt(view.state.selection.main.head)
      const from = filled(l.text) ? l.to : l.from
      const insert = filled(l.text) ? `\n${x}\n` : `${x}\n`
      view.dispatch({ changes: { from, insert }, selection: { anchor: from + insert.length }, userEvent: 'input' })
    }
  }

  /** 今の編集欄を、ファイルの形に。前から時刻のある行は、そのまま */
  const project = (): string => {
    const l = [...yaml, ...fromRows(rows(view.state))]
    return toText(stamp.join(stamp.update(base === null ? stamp.parse(toLines(fresh())) : stamp.parse(toLines(base)), l, dates.stampNow(), gone)))
  }
  const sameWords = (a: string, b: string) => { const p = (x: string) => stamp.texts(stamp.parse(toLines(x))).join('\n'); return p(a) === p(b) }
  /** ファイルの中身を編集欄へ。変わった所だけを動かす */
  const pull = (raw: string) => {
    const p = plan(split(raw)), old = view.state.doc.toString()
    if (p.text === old) { view.dispatch({ effects: setNotes.of(p.notes) }); return }
    let a = 0, b = 0
    while (a < old.length && a < p.text.length && old[a] === p.text[a]) a++
    while (b < old.length - a && b < p.text.length - a && old[old.length - 1 - b] === p.text[p.text.length - 1 - b]) b++
    view.dispatch({ changes: { from: a, to: old.length - b, insert: p.text.slice(a, p.text.length - b) }, effects: setNotes.of(p.notes), annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] })
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let dirty = false, saving: Promise<void> = Promise.resolve()
  const later = () => { dirty = true; clearTimeout(timer); timer = setTimeout(() => void save(), 500) }
  const save = () => {
    clearTimeout(timer)
    saving = saving.then(async () => {
      if (!dirty) return
      dirty = false
      const was = base, text = project()
      if (sameWords(text, was ?? fresh())) return
      try {
        const c = await app.store.save(name, was, text)
        const typed = view.composing || doc_(texts(project())) !== doc_(texts(text))
        if (typed) {
          // 書いている間に、また打った。編集欄は text の続きなので、base は text。
          // c.after にすると、外で足された（編集欄にまだ無い）行を、次に「消した」と読んでしまう
          base = text
          dirty = true
          later()
        } else { base = c.after; pullKeep(c.after) }
      } catch (e) { dirty = true; console.error(e); app.toast(t('書けませんでした。もう一度試します')); later() }
    })
    return saving
  }
  const texts = (raw: string) => stamp.texts(stamp.parse(toLines(raw))).join('\n')
  const doc_ = (x: string) => toLines(x).filter((l) => !doc.isMark(l)).join('\n')
  /** 目次の書きかけの空の行などは、ファイルに無くても消さない */
  const pullKeep = (raw: string) => {
    const shown = doc_(texts(raw)), mine = doc_(texts(project()))
    if (shown !== mine) { pull(raw); return }
    // 違うのは目印だけ。付いた目印を持たせる
    const list = rows(view.state), next = split(raw).filter((r) => !(r.raw && r.text === '')), kept = list.map((r, i) => i)
      .filter((i) => !(i < list.findIndex((r) => r.text === doc.JOURNAL) && /^[ \t]*- $/.test(list[i].text)))
    if (kept.length !== next.length) { pull(raw); return }
    kept.forEach((i, k) => { list[i].above = next[k].above })
    view.dispatch({ effects: setNotes.of(plan(list).notes) })
  }

  let stop = () => {}
  if (useVim) stop = vimKeys(app, name, view)
  const hints: [string, string][] = [['gj', t('今日')], ['gm', t('まとめる')], ['gu', t('上')], ['gh/gl', t('前後')], ['gi', 'index'], ['gs', t('検索')], ['gb', t('リンク')], ['gH', t('設定')]]
  const el = h('div', { class: 'pagewrap' }, h('main', { class: 'scroll page' }, view.dom),
    useVim && h('footer', { class: 'keys' }, h('span', { class: 'grow' }, name), hints.map(([k, l]) => h('span', null, h('kbd', null, k), ` ${l}`))))
  const last = () => view.state.doc.length
  return {
    el,
    input: {
      focus: () => view.focus(), focused: () => view.hasFocus,
      // 前の日を見ていたら、書いている日へ
      atEnd: () => name === app.writing && !view.state.sliceDoc(view.state.selection.main.head).trim(),
      end: async () => {
        if (name !== app.writing) return app.go({ v: 'day', name: app.writing })
        view.dispatch({ selection: { anchor: last() }, effects: EditorView.scrollIntoView(last(), { y: 'end' }) })
      },
      rule: () => {
        // Neovim 版と同じ：一番下に区切りを入れて、その下から続ける
        const x = view.state.doc.toString(), words = x.trimEnd()
        if (name !== app.writing || words.endsWith(doc.JOURNAL)) return
        view.dispatch({ changes: { from: words.length, to: last(), insert: /(^|\n)---$/.test(words) ? '\n\n' : '\n\n---\n\n' }, userEvent: 'input' })
        view.dispatch({ selection: { anchor: last() }, scrollIntoView: true })
      },
    },
    async refresh() {
      // 保存が動いていない時にだけ読む。読んでいる間に保存が始まったら、やり直す
      // （保存中は dirty が下りているので、書きかけが無いように見える）
      let now: string | null
      for (;;) {
        const s = saving
        await s
        now = await app.store.read(name)
        if (s === saving) break
      }
      if (now === null || now === base) return
      if (dirty) return save() // 書きかけがあれば、合わせてから入る
      base = now
      pullKeep(now)
    },
    spot: () => ({ pos: view.state.selection.main.head, top: el.firstElementChild!.scrollTop }),
    flush: async () => { if (dirty) await save(); await saving },
    close: () => { clearTimeout(timer); stop(); view.destroy() },
    shown() {
      const k = app.linking
      app.linking = undefined
      if (k?.name === name) {
        const l = view.state.doc.lineAt(Math.min(k.pos, view.state.doc.length))
        if (k.text) {
          const from = filled(l.text) ? l.to : l.from, insert = filled(l.text) ? `\n${k.text}` : k.text
          view.dispatch({ changes: { from, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: 'input' })
        } else view.dispatch({ selection: { anchor: Math.min(k.pos, view.state.doc.length) }, scrollIntoView: true })
        view.focus()
        return
      }
      const text = view.state.doc.toString()
      let pos = text.length
      if (at.id || at.at !== undefined) {
        const l = stamp.texts(stamp.parse(toLines(base ?? '')))
        const i = at.at ?? doc.target(l, at.id!)
        // 隠した行の分を除いた番号
        const n = i - yaml.length - l.slice(yaml.length, i).filter(doc.isMark).length
        if (i >= 0) pos = view.state.doc.line(Math.max(1, Math.min(n + 1, view.state.doc.lines))).from
      }
      view.dispatch({ selection: EditorSelection.cursor(pos), effects: EditorView.scrollIntoView(pos, { y: at.id && !at.id.startsWith('r') ? 'start' : at.id || at.at !== undefined ? 'center' : 'end' }) })
      view.focus()
      const s = at.spot as { pos: number; top: number } | undefined
      if (s) { view.dispatch({ selection: { anchor: Math.min(s.pos, view.state.doc.length) } }); requestAnimationFrame(() => { el.firstElementChild!.scrollTop = s.top }) }
    },
  }
}

let vimApp: { app: App; name: string; view: EditorView } | undefined
let defined = false
/** g のキー。ほかの Vim の動きは codemirror-vim のもの */
function vimKeys(app: App, name: string, view: EditorView): () => void {
  const me = { app, name, view }
  vimApp = me
  if (!defined) {
    defined = true
    const on = (key: string, run: (x: NonNullable<typeof vimApp>) => unknown) => {
      const id = `alma_${key.charCodeAt(1)}_${key}`
      Vim.defineAction(id, () => { if (vimApp) void run(vimApp) })
      Vim.mapCommand(key, 'action', id, {}, { context: 'normal' })
    }
    on('gj', (x) => x.app.today())
    on('gm', (x) => x.app.go({ v: 'sum', name: x.name }))
    on('gu', (x) => x.app.go({ v: 'upper', name: dates.parent(x.name)!, focus: x.name }))
    on('gi', (x) => x.app.go({ v: 'upper', name: dates.INDEX }))
    on('gs', (x) => x.app.go({ v: 'search' }))
    on('gH', (x) => x.app.go({ v: 'settings' }))
    on('gT', (x) => quick(x.app))
    const step = async (x: NonNullable<typeof vimApp>, d: 1 | -1) => {
      const all = (await x.app.store.names()).filter((n) => dates.kind(n) === 'day')
      const n = d < 0 ? all.find((y) => y < x.name) : all.filter((y) => y > x.name).at(-1)
      if (n) await x.app.go({ v: 'day', name: n }, { replace: true })
    }
    on('gh', (x) => step(x, -1))
    on('gl', (x) => step(x, 1))
    // ブロックを探して、カーソルの下にそのリンクを入れる
    on('gb', (x) => { x.app.linking = { name: x.name, pos: x.view.state.selection.main.head }; return x.app.go({ v: 'search' }) })
  }
  return () => { if (vimApp === me) vimApp = undefined }
}
