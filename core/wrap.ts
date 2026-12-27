// 改行の無い長い行（音声入力など）を、読みやすい所で改行する。文字は1つも変えない
import { loadDefaultJapaneseParser } from 'budoux'

const parser = loadDefaultJapaneseParser()
const IDEAL = 22, MAX = 32
export const LONG = 40 // これを超える行だけ
const END = /(かも|かな|だよね|よね|ちゃうね|だね|だろう|っていう話|でいい|感じ|しれない|書かない|する|です|ます|だ|た)$/
const MID = /(けど|けれど|から|ので|なくても|ても|って|のは|たら|し|うーん)$/
const HEAD = /^(うーん|でも|ただ|だから|そして|あくまで|どうだろう|つまり|そういえば|そういうのは|まあ|あと|それで|じゃあ|それと|それから|ところで|次に|さて|ちなみに)/
const WORDS = /うーん|どうだろう|でも(?=[^、。])|ただ(?=[^のでい])|だから|そして|あくまで|つまり|そういえば|そういうのは|じゃあ/g
const len = (s: string) => [...s].length

/** 文節の境に、「けど|でも」のような切れ目を足す */
function pieces(t: string): string[] {
  const cut = new Set([0, t.length])
  let n = 0
  for (const w of parser.parse(t)) cut.add(n += w.length)
  for (const m of t.matchAll(WORDS)) {
    if (m[0] === 'でも' && !/(けど|けれど|うーん|ね|よ|かな|かも|だ|た|い|る)$/.test(t.slice(0, m.index))) continue
    cut.add(m.index)
  }
  for (const m of t.matchAll(/けど|けれど|っていう話|だよね|ちゃうね|かも(?!し)|うーん|だろう|[。？、]/g)) cut.add(m.index + m[0].length)
  for (const m of t.matchAll(/(?<=っ)て(?=いう)|(?<=って)(?=いう)/g)) { cut.delete(m.index); cut.delete(m.index + m[0].length) }
  const c = [...cut].sort((a, b) => a - b)
  return c.slice(1).map((e, i) => t.slice(c[i], e))
}

function score(a: string, b: string): number {
  let s = 0
  if (END.test(a)) s += 5
  if (MID.test(a)) s += 4
  if (HEAD.test(b)) s += 6
  if (/^(っていう|という|思っ)/.test(b)) s -= 8
  if (a.endsWith('も') && b.startsWith('いい')) s -= 8
  if (/[。？]$/.test(a)) s += 8
  else if (a.endsWith('、')) s += 4
  return s
}

export function wrapLine(t: string): string[] {
  if (len(t) <= LONG || !/[ぁ-んァ-ヶ一-龠]/.test(t) || /^[ \t]*(\[|!\[|https?:|[|<>`]|\d+[.)] |[-*+#] )/.test(t) || /https?:\/\/|\]\(/.test(t)) return [t]
  const c = pieces(t), n = c.length
  const best: [number, number][] = [[0, 0]]
  for (let j = 1; j <= n; j++) {
    best[j] = [-Infinity, j - 1]
    for (let i = j - 1; i >= 0; i--) {
      const a = c.slice(i, j).join('')
      if (len(a) > MAX && i < j - 1) break
      let s = best[i][0] - ((len(a) - IDEAL) / 6) ** 2 - 1
      if (j < n) s += score(a, c.slice(j, j + 3).join(''))
      if (s > best[j][0]) best[j] = [s, i]
    }
  }
  const out: string[] = []
  for (let j = n; j > 0; j = best[j][1]) out.unshift(c.slice(best[j][1], j).join(''))
  return out
}
/** 改行した行の間に、空行を入れる。言い出しの言葉の前と、文が終わって何行か続いた所。短い締めの一言は切り離さない */
export function space(l: string[]): string[] {
  const out = l.slice(0, 1)
  let n = 1
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1]
    const tail = len(l.slice(i).join('')) < 15
    if ((n >= 2 && HEAD.test(l[i])) || (!tail && ((n >= 3 && (END.test(a) || /[。？]$/.test(a))) || (n >= 5 && MID.test(a))))) { out.push(''); n = 0 }
    out.push(l[i])
    n++
  }
  return out
}
export const wrap = (text: string): string => text.split('\n').flatMap((l) => space(wrapLine(l))).join('\n')
