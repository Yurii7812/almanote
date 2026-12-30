// スマホの小さい版の動き。どれも「行の並びとカーソルの行 → 新しい行の並び」で、画面やファイルには触らない
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import { split } from '../core/stamp.ts'
import { filled } from '../core/text.ts'

export interface Edit { lines: string[]; row: number }
/** ジャーナルの、区切りから区切りまで。first は最初の文の行。rule は上の区切りの行（無ければ -1）、
 * done は「----」、id は first が入っているブロックの番号（目印の前なら 0）。Neovim 版の doc.sections と同じ */
export interface Topic { from: number; to: number; first: number; rule: number; done: boolean; id: number }

export function topics(lines: string[]): Topic[] {
  const j = doc.parse(lines).journal ?? -1
  if (j < 0) return []
  const out: Topic[] = []
  let from = j + 1, mark = 0
  for (let i = j + 1; i <= lines.length; i++) {
    if (i < lines.length && !doc.isRule(lines[i])) continue
    const rule = from - 1 > j && doc.isRule(lines[from - 1]) ? from - 1 : -1
    let first = -1
    for (let k = from; k < i; k++) {
      const id = doc.markId(lines[k])
      if (id !== undefined) mark = id
      else if (first < 0 && filled(lines[k]) && !doc.isMark(lines[k])) {
        first = k
        out.push({ from, to: i, first, rule, done: rule >= 0 && lines[rule].includes('----'), id: mark })
      }
    }
    from = i + 1
  }
  return out
}

/** 話（topics の番号）→ その目次の行（parse の items の番号）。「----」の話と目次の行を、番号ごとに順に対応させる */
function entries(lines: string[]): Map<number, number> {
  const all = topics(lines), items = doc.parse(lines).items, out = new Map<number, number>()
  for (const id of new Set(items.map((x) => x.id))) {
    const t = items.flatMap((x, i) => (x.id === id && x.ind === '' && filled(x.text) ? [i] : []))
    const g = all.flatMap((x, i) => (x.done && x.id === id ? [i] : []))
    if (t.length === g.length) g.forEach((x, k) => out.set(x, t[k]))
  }
  // 「----」の無い話（前の版で書いた分）は、話の上の目印の番号の目次
  all.forEach((x, i) => {
    if (out.has(i)) return
    for (let k = x.from; k < x.first; k++) {
      const at = items.findIndex((it) => it.id === doc.markId(lines[k]))
      if (at >= 0 && ![...out.values()].includes(at)) out.set(i, at)
    }
  })
  return out
}
/** その話の目次の行 */
export function entryOf(lines: string[], t: Topic) {
  const i = entries(lines).get(topics(lines).findIndex((x) => x.first === t.first))
  return i === undefined ? undefined : doc.parse(lines).items[i]
}
/** 目次の行ごとの、着き先の行（その話の一番上。分からなければ目印の所）と題 */
export function tocRows(lines: string[]): [number, string][] {
  const all = topics(lines), d = doc.parse(lines), of = new Map([...entries(lines)].map(([t, i]) => [i, all[t].first]))
  return d.items.flatMap((it, i) => {
    const at = of.get(i) ?? d.marks.find((m) => m.id === it.id)?.at
    return at === undefined ? [] : [[at, it.text] as [number, string]]
  })
}
/** 目次の id へのリンクの着き先（その目次の話の一番上）。表示名が同じ目次、無ければ（ブロックの番号の形でなければ）最初の目次 */
export function tocPlace(lines: string[], id: number, label: string): number | undefined {
  const items = doc.parse(lines).items
  let i = items.findIndex((x) => x.id === id && x.text === label)
  if (i < 0 && !/^\d+-\d+-\d+\(\d+\)$/.test(label)) i = items.findIndex((x) => x.id === id)
  if (i < 0) return
  const t = [...entries(lines)].find((x) => x[1] === i)?.[0]
  return t === undefined ? undefined : topics(lines)[t].first
}

export const topicAt = (lines: string[], row: number): Topic | undefined => {
  const all = topics(lines)
  return [...all].reverse().find((t) => row >= t.from) ?? all[0]
}

/** `[` `]`：前／次の区切りの話の頭へ。`{` `}`：まだ目次に入れていない話へ */
export function move(lines: string[], row: number, dir: 1 | -1, untocOnly: boolean): number {
  const done = untocOnly ? entries(lines) : new Map<number, number>()
  const at = topics(lines).filter((_, i) => !done.has(i)).map((t) => t.first)
  const to = dir > 0 ? at.find((r) => r > row) : [...at].reverse().find((r) => r < row)
  return to ?? row
}

const nextId = (lines: string[]) => {
  const d = doc.parse(lines)
  return Math.max(0, ...d.items.map((x) => x.id), ...d.marks.map((x) => x.id)) + 1
}
/** 題を付けずに入れる時の、書き出し40字 */
export function headText(lines: string[], row: number): string {
  const l = lines[row] ?? ''
  const t = l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[ \t]*(?:[-*+#>]+|\d+[.)]) +/, '').replace(/[[\]\\]/g, '').trim()
  return [...t].slice(0, 40).join('')
}
/** ga / gA：カーソルの話を目次に入れる。もう入っていれば、題を直す。番号はその話のブロックのもので、上の区切りを「----」にする */
export function addToc(lines: string[], row: number, title?: string): Edit | undefined {
  const t = topicAt(lines, row)
  if (!t) return
  let out = [...lines], at = row
  const text = (title ?? headText(lines, t.first)).trim()
  if (!text) return
  const all = topics(lines), n = all.findIndex((x) => x.first === t.first), had = entries(lines).get(n)
  const items = doc.parse(out).items.map((x) => ({ id: x.id, ind: x.ind, text: x.text }))
  if (had !== undefined) items[had].text = text
  else {
    let id = t.id
    if (!id) {
      id = nextId(out)
      out.splice(t.first, 0, `<a id="${id}"></a>`)
      if (at >= t.first) at++
    }
    if (t.rule >= 0) out[t.rule] = '----'
    // 同じ番号の目次の中では、話の順に並べる
    const before = all.slice(0, n).filter((x) => x.done && x.id === id).length
    const same = items.flatMap((x, i) => (x.id === id ? [i] : []))
    const where = same[before] ?? (same.length ? same[same.length - 1] + 1 : items.filter((x) => x.id < id).length)
    items.splice(where, 0, { id, ind: '', text })
  }
  const size = out.length
  out = doc.setToc(out, items)
  return { lines: out, row: at + out.length - size }
}

/** 上に空行が要るか。文があれば要る。区切り・見出し・目印・箇条書きの後は足さない */
export const needsGap = (above: string | undefined) =>
  filled(above) && !doc.isRule(above) && !doc.isMark(above) && !/^#|^[ \t]*[-*+] |^---$/.test(above!)

/** gr：カーソルの下（空の行ならそこ）にリンクの行を入れる */
export function insertLink(lines: string[], row: number, link: string, kind: dates.Kind): Edit {
  const out = [...lines]
  const line = out[row] ?? ''
  let text = link
  if (kind === 'day') {
    const it = doc.item(line)
    const j = out.indexOf(doc.JOURNAL)
    if (it) text = doc.itemLine(it.id, it.ind, link)
    else if (j >= 0 && row < j) row = j
  } else {
    row = Math.max(row, doc.head(out).last)
    const m = /^([ \t]*)[-*+] /.exec(line)
    text = `${m?.[1] ?? ''}- ${link}`
  }
  const blank = !(out[row] ?? '').replace(/^[ \t]*[-*+]( |$)/, '').trim()
  let at = row < doc.head(out).last || out[row] === doc.JOURNAL || !blank ? row + 1 : row
  if (at === row) out.splice(row, 1)
  const add = needsGap(out[at - 1]) && !/^[ \t]*[-*+] /.test(text) ? ['', text] : out[at - 1] === doc.JOURNAL ? ['', text] : [text]
  // ジャーナルの見出しや空行との間も、詰めない
  out.splice(at, 0, ...add)
  return { lines: out, row: at + add.length - 1 }
}

/** 区切りを、カーソルの行の下に入れる */
export function insertRule(lines: string[], row: number): Edit {
  const j = lines.indexOf(doc.JOURNAL)
  let at = Math.max(row, j)
  while (at > j && !filled(lines[at])) at--
  if (at <= j || doc.isRule(lines[at])) return { lines, row }
  let next = at + 1
  while (next < lines.length && !filled(lines[next])) next++
  const rest = lines.slice(next)
  if (rest.length && doc.isRule(rest[0])) return { lines, row }
  const head = [...lines.slice(0, at + 1), '', '---', '']
  return { lines: [...head, ...(rest.length ? ['', ...rest] : [''])], row: head.length }
}

/** 目次の題 */
export const titles = (lines: string[]) => new Map(doc.parse(lines).items.map((x) => [x.id, x.text]))
/** 目次の題を直した時、同じ題で引用していた所も直す（自分で付けた名前は、そのまま） */
export function follow(text: string, name: string, changed: [number, string, string][]): string {
  for (const [id, was, now] of changed) text = text.replaceAll(`[${was}](${name}.md#${id})`, () => `[${now}](${name}.md#${id})`)
  return text
}

/** 名前をつけたファイルに「# 目次」と「# 本文」が無ければ、名前と、作った所へのリンクの下に作る */
export function ensureBody(lines: string[], row: number): Edit {
  const d = doc.parse(lines)
  if (d.journal !== undefined) return { lines, row }
  const blank = (i: number) => i < lines.length && !filled(lines[i])
  let at: number, top: string[]
  if (d.toc !== undefined) {
    at = d.toc + 1
    while (blank(at) || (at < lines.length && doc.item(lines[at]))) at++
    top = lines.slice(0, at)
    if (filled(top[top.length - 1])) top.push('')
    top.push(doc.BODY, '')
  } else {
    let head = lines[0]?.startsWith('# ') ? 1 : 0
    at = head
    while (blank(at)) at++
    if (head === 1 && /^\[[^\]]*\]\([^)]*\.md[#r\d]*\)$/.test(lines[at] ?? '')) {
      head = ++at
      while (blank(at)) at++
    }
    top = lines.slice(0, head)
    if (head > 0) top.push('')
    top.push(doc.TOC, '', doc.BODY, '')
  }
  const out = [...top, ...lines.slice(at)]
  return { lines: out, row: row >= at ? row + out.length - lines.length : 0 }
}

/** ファイル from の row 行にある note へのリンクが、gn で note を作った場所のものか。body は note の中身 */
export function madeHere(lines: string[], from: string, row: number, note: string, body: string[]): boolean {
  let i = doc.head(body).yaml
  if (body[i]?.startsWith('# ')) i++
  while (i < body.length && !filled(body[i])) i++
  const to = /^\[[^\]]*\]\(([^)]*)\)$/.exec(body[i] ?? '')?.[1]
  const m = /^(.*?)\.md(?:#(r?\d+))?$/.exec(to ?? '')
  if (!m || m[1] !== from) return false
  if (!m[2]) return true
  // 行の目印（r1 など）なら、その下の最初の note へのリンク
  if (m[2].startsWith('r')) {
    const at = lines.indexOf(`<a id="${m[2]}"></a>`)
    return at >= 0 && lines.findIndex((l, k) => k > at && l.includes(`](${note}.md`) && !doc.item(l)) === row
  }
  let after = false, marks = 0
  for (let k = 0; k < lines.length; k++) {
    const id = doc.markId(lines[k])
    if (after && id !== undefined && ++marks > 1) return false
    if (id === +m[2]) after = true
    if (after && lines[k].includes(`](${note}.md`) && !doc.item(lines[k])) return k === row
  }
  return false
}

/** 名前を変えたファイルへのリンクを直す。表示名が前の名前そのままなら、それも。own なら「# 名前」の見出しも */
export function renamed(lines: string[], old: string, now: string, own: boolean): string[] {
  let head = !own
  return lines.map((l) => {
    for (const tail of [')', '#']) {
      l = l.replaceAll(`[${old}](${old}.md${tail}`, () => `[${now}](${now}.md${tail}`)
      l = l.replaceAll(`](${old}.md${tail}`, () => `](${now}.md${tail}`)
    }
    if (!head && l === `# ${old}`) { head = true; return `# ${now}` }
    return l
  })
}

/** gn で付けたままの名前 */
export const untitled = (name: string) => /^無題-\d{8}-\d{6}(-\d+)?$/.test(name)
