// 音声入力などで句読点が足りない行に、、。？を足す。モデルは hayamimi-punct-ja-4class（INT8）
// 元の字で変えるのは、日本語の直後の半角 ? → ？ だけ

/** ids（<s> … </s>）から、トークンごとの 5 クラスの値を返す */
export type Infer = (ids: number[]) => Promise<ArrayLike<number>>

const LABELS = ['', '、', '。', '。', '！'] // ？は勝手に付けない。疑問と見た所も。
const MARKS = '。、！？!?…,.，．'
const COMMA_MIN = 0.5
const CHUNK = 400
const JA = /[ぁ-んァ-ヶ一-龠]/
const SKIP = /^[ \t]*(\[|!\[|https?:|[|<>`]|\d+[.)] |[-*+#] )|https?:\/\/|\]\(/

/** 8 字以上の文で、行の終わりに句読点が無いか、30 字を超えて句読点の無い所がある */
export function needs(line: string): boolean {
  const c = [...line.trim()]
  if (c.length < 8 || !prose(line.trim())) return false
  let run = 0, longest = 0
  for (const x of c) { run = MARKS.includes(x) ? 0 : run + 1; longest = Math.max(longest, run) }
  return !MARKS.includes(c[c.length - 1]) || longest > 30
}

export const fullWidth = (s: string): string =>
  s.replace(/(?<=[ぁ-んァ-ヶ一-龠ー々」』）？])\?+/g, (q) => '？'.repeat(q.length))

// 改行・空行。almanote.nvim の tools/punct.py・スマホの句読点アプリと同じ決まり
const CONT = /([てでがをにはともへやのしばず、]|から|ので|けど|のに|たら|なら|って)$/
const NOUN = /(こと|もの|かも)$/
const NEXT = /^(けど|だけど|ので|のに|って|んだ|んで|です|ます)/
const prose = (l: string): boolean => JA.test(l) && !SKIP.test(l) && !/^[・■□●○◆◇※①-⑨]/.test(l.trimStart())

/** 行が文の途中で切れているか。「。？！」で終わる行と、短い言葉を並べた行は、つながない */
const continues = (last: string, next: string): boolean =>
  !/[。？！]$/.test(last) && (last.endsWith('、') || NEXT.test(next) || ([...last].length >= 6 && CONT.test(last) && !NOUN.test(last)))

/** すでにある改行は残し、文の途中で切れた所だけつなぐ。空行は、文の途中でなければ残す。句読点を足す前に行う（切れた所に。が付かないように） */
export function joinLines(s: string): string {
  const out: string[] = []
  let para: string | undefined, last = '', gap = 0
  for (const l of s.split('\n')) {
    const t = l.trim()
    if (!t) { gap++; continue }
    if (para !== undefined && prose(l) && continues(last, t)) { para += t; last = t; gap = 0; continue }
    if (para !== undefined) out.push(para)
    for (; gap > 0; gap--) if (!out.length || out[out.length - 1]) out.push('')
    if (prose(l)) { para = l.trimEnd(); last = t } else { para = undefined; out.push(l) }
  }
  if (para !== undefined) out.push(para)
  for (; gap > 0; gap--) out.push('')
  return out.join('\n')
}

/** 文の切れ目で分ける（空行を入れる場所を探すのに使う） */
export const splitLines = (s: string): string =>
  s.split('\n').map((l) => prose(l) ? l.replace(/([。？！])(?![。？！」』）]|という|っていう|って|$)[ 　]*/g, '$1\n') : l).join('\n')

// 空行は字数の境目で決めず、ゆるく決める。ちょうどいい段落の長さは全体が長いほど少しずつ大きくし（30〜100字）、
// それに近くなる切れ目を全体を見て選ぶ。「。」と入っている改行が先で、「、」は切ったほうがずっと読みやすい時だけ
const COMMA = 0.25 // 「、」で切る分の重み
const SHORTEST = 12 // これより短い段落は作らない
type Piece = { t: string; sep: string; cost: number }

function fit(pieces: Piece[], want: number): string {
  const n = pieces.length, best = [0, ...Array<number>(n).fill(Infinity)], back = Array<number>(n + 1).fill(0)
  for (let j = 1; j <= n; j++) {
    let length = 0
    for (let i = j - 1; i >= 0; i--) {
      length += [...pieces[i].t.trim()].length
      const cost = best[i] + ((length - want) / want) ** 2 + (i ? pieces[i].cost : 0) + (length < SHORTEST && (i || j < n) ? 10 : 0)
      if (cost < best[j]) { best[j] = cost; back[j] = i }
    }
  }
  const cuts = new Set<number>()
  for (let j = n; j > 0;) { j = back[j]; cuts.add(j) }
  return pieces.map((p, k) => (!k ? '' : cuts.has(k) ? '\n\n' : p.sep) + p.t).join('')
}

export function addBlanks(s: string): string {
  const want = Math.min(100, Math.max(30, [...s.replace(/\n/g, '')].length * 0.2 + 15))
  const out: string[] = []
  let block: string[] = []
  const flush = () => {
    const pieces: Piece[] = []
    for (const line of block)
      splitLines(line).split('\n').forEach((sentence, j) =>
        (sentence.match(/[^、]*、|[^、]+$/g) ?? []).forEach((t, k) => pieces.push({ t, sep: j || k ? '' : '\n', cost: k ? COMMA : 0 })))
    if (pieces.length) out.push(fit(pieces, want))
    block = []
  }
  for (const l of s.split('\n')) {
    if (l.trim() && prose(l)) block.push(l)
    else { flush(); out.push(l) }
  }
  flush()
  return out.join('\n')
}

// あいさつや単語だけの文。「。」は付けず、付いていたら取る（漢字・カタカナ・英数だけは10字まで、ひらがなだけは6字まで、ほかは下の一覧）
const GREETINGS = ['おはようございます', 'ありがとうございます', 'ありがとうございました', 'おやすみなさい', 'お疲れ様でした', 'お疲れさまでした', 'よろしくお願いします', 'よろしくお願いいたします', 'お疲れ様', 'お疲れさま', 'お疲れ様です', 'お疲れさまです', 'お願いします', 'よろしくです', '了解です', '了解しました']

/** それだけの文なら「。」を取った文、そうでなければ undefined */
export function alone(text: string): string | undefined {
  const t = text.trim(), body = t.replace(/[。．]+$/, '')
  if (body.includes('\n') || !prose(body) || /[。、！？!?]/.test(body)) return undefined
  return /^(?:[ァ-ヶー一-龠々A-Za-z0-9Ａ-Ｚａ-ｚ０-９]{1,10}|[ぁ-んー〜～]{1,6})$/.test(body) || GREETINGS.includes(body) ? text.replace(t, body) : undefined
}

/** 改行と空行をまとめて整える */
export const tidyLines = (s: string): string => addBlanks(joinLines(s))

/** 句読点の道具を動かすか。改行も整える時は、つないでから調べる */
export const wanting = (text: string, breaks: boolean): boolean => {
  const bare = alone(text)
  return bare !== undefined ? bare !== text : (breaks ? joinLines(text) : text).split('\n').some(needs)
}

export class Punctuator {
  private ids = new Map<string, number>()
  private scores: number[] = []
  private longest = 1
  private unknown: number
  private infer: Infer

  /** vocab は「トークン<TAB>点」を1行ずつ */
  constructor(vocab: string, infer: Infer) {
    let min = 0
    for (const line of vocab.split('\n')) {
      if (!line) continue
      const tab = line.lastIndexOf('\t'), t = line.slice(0, tab), s = Number(line.slice(tab + 1))
      min = Math.min(min, s)
      this.longest = Math.max(this.longest, t.length)
      this.ids.set(t, this.scores.length)
      this.scores.push(s)
    }
    this.unknown = min - 10
    this.infer = infer
  }

  /** SentencePiece Unigram の Viterbi（知らない字はバイトに分ける） */
  private tokens(s: string): { id: number; end: number }[] {
    const n = s.length, best = new Array<number>(n + 1).fill(-Infinity), from = new Array<number>(n + 1), tok = new Array<number>(n + 1)
    best[0] = 0
    for (let i = 0; i < n; i += s.codePointAt(i)! > 0xffff ? 2 : 1) {
      if (best[i] === -Infinity) continue
      const one = i + (s.codePointAt(i)! > 0xffff ? 2 : 1)
      let single = false
      for (let j = one; j <= Math.min(n, i + this.longest); j++) {
        const id = this.ids.get(s.slice(i, j))
        if (id === undefined || id < 15) continue // 0〜14 は制御用
        if (j === one) single = true
        const v = best[i] + this.scores[id]
        if (v > best[j]) { best[j] = v; from[j] = i; tok[j] = id }
      }
      if (!single && best[i] + this.unknown > best[one]) { best[one] = best[i] + this.unknown; from[one] = i; tok[one] = -1 }
    }
    const out: { id: number; end: number }[] = []
    for (let j = n; j > 0; j = from[j]) {
      if (tok[j] >= 0) { out.push({ id: tok[j], end: j }); continue }
      for (const b of [...new TextEncoder().encode(s.slice(from[j], j))].reverse())
        out.push({ id: this.ids.get(`<0x${b.toString(16).toUpperCase().padStart(2, '0')}>`)!, end: j })
    }
    return out.reverse()
  }

  private async chunk(text: string): Promise<string> {
    // モデルには NFKC にした字を渡し、位置は元の字に対応させる
    let input = ''
    const ends: number[] = []
    const t = text.trim(), start = text.indexOf(t)
    let at = start
    for (const c of t.match(/[\s\S][ﾞﾟ]*/gu) ?? []) {
      at += c.length
      const norm = /^\s/.test(c) ? '▁' : c.normalize('NFKC')
      input += norm
      for (let k = 0; k < norm.length; k++) ends.push(at)
    }
    if (!input) return text
    const tokens = this.tokens(input)
    const logits = await this.infer([1, ...tokens.map((x) => x.id), 2])
    const mark = new Map<number, string>()
    tokens.forEach((tk, i) => {
      const l = Array.from({ length: 5 }, (_, k) => logits[(i + 1) * 5 + k])
      const sum = l.reduce((a, v) => a + Math.exp(v), 0)
      let top = 0 // ！は使わない。、は確かな時だけ
      for (let k = 1; k < 4; k++) if (!(k === 1 && Math.exp(l[1]) / sum < COMMA_MIN) && l[k] > l[top]) top = k
      if (top > 0) mark.set(ends[tk.end - 1], LABELS[top])
    })
    let out = ''
    for (let i = 0; i < text.length; i++) {
      out += text[i]
      const m = mark.get(i + 1)
      if (m && !MARKS.includes(text[i]) && !(i + 1 < text.length && MARKS.includes(text[i + 1]))) out += m
    }
    return out
  }

  /** 1行に足す */
  async line(text: string): Promise<string> {
    let out = ''
    for (let i = 0; i < text.length; ) {
      let end = Math.min(text.length, i + CHUNK)
      if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end--
      out += await this.chunk(text.slice(i, end))
      i = end
    }
    return fullWidth(out)
  }

  /** 足りない行だけに足す */
  async add(text: string, breaks = false): Promise<string> {
    const bare = alone(text)
    if (bare !== undefined) return bare
    const lines = (breaks ? joinLines(text) : text).split('\n')
    for (let i = 0; i < lines.length; i++) if (needs(lines[i])) lines[i] = await this.line(lines[i])
    return breaks ? addBlanks(lines.join('\n')) : lines.join('\n')
  }
}
