// 編集欄（CodeMirror）で、文字としては見せない「行に付いた印」を持つ。目次の番号や、ブロックの目印など。
// 文字ではないので、消したり書き換えたりできない。行を消しても元に戻しても、印は付いてくる
import { invertedEffects } from '@codemirror/commands'
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state'

/** head: その行の頭に隠れている文字（目次の番号）。above: すぐ上に隠れている行（目印） */
export interface Note { pos: number; head?: string; above?: string; raw?: boolean }
export const setNotes = StateEffect.define<Note[]>()
export const notes = StateField.define<Note[]>({
  create: () => [],
  update(v, tr) {
    if (tr.docChanged) v = v.map((n) => ({ ...n, pos: tr.changes.mapPos(n.pos, -1) }))
    for (const e of tr.effects) if (e.is(setNotes)) v = e.value
    return v
  },
})
export const annotations: Extension = [notes, invertedEffects.of((tr) => (tr.docChanged ? [setNotes.of(tr.startState.field(notes))] : []))]

export interface Row { text: string; head?: string; raw?: boolean; above: string[] }
/** 行ごとの文字と印 */
export function rows(s: EditorState): Row[] {
  const out: Row[] = []
  for (let i = 1; i <= s.doc.lines; i++) out.push({ text: s.doc.line(i).text, above: [] })
  for (const n of s.field(notes)) {
    const l = s.doc.lineAt(n.pos)
    if (n.above !== undefined) out[l.number - 1].above.push(n.above)
    else if (l.from === n.pos) Object.assign(out[l.number - 1], { head: n.head, raw: n.raw })
  }
  return out
}
/** 行の並び → 文字と印 */
export function plan(list: Row[]): { text: string; notes: Note[] } {
  const ns: Note[] = []
  let pos = 0
  for (const r of list) {
    for (const above of r.above) ns.push({ pos, above })
    if (r.head !== undefined || r.raw) ns.push({ pos, head: r.head, raw: r.raw })
    pos += r.text.length + 1
  }
  return { text: list.map((r) => r.text).join('\n'), notes: ns }
}
