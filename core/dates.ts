// 日・週・月・年・index のファイル名と、その上下の関係
export type Kind = 'day' | 'week' | 'month' | 'year' | 'index'
export const INDEX = 'index'
const SHORT = 3 // 月で切れた週がこの日数以下なら、同じ月の隣の週にくっつける

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay()

/** その月の週の始まりの日の並びと、月の日数 */
function weeks(y: number, m: number): { at: number[]; days: number } {
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const at = [1]
  for (let d = 2; d <= days; d++) if (weekday(y, m, d) === 0) at.push(d)
  if (at[1] - at[0] <= SHORT) at.splice(1, 1)
  if (days - at[at.length - 1] + 1 <= SHORT) at.pop()
  return { at, days }
}

function week(name: string): { m: number; from: number; to: number } | undefined {
  const x = /^(\d{4})-(\d\d)-w(\d)$/.exec(name)
  if (!x) return
  const [y, m, n] = [+x[1], +x[2], +x[3]]
  if (m < 1 || m > 12) return
  const { at, days } = weeks(y, m)
  if (n < 1 || n > at.length) return
  return { m, from: at[n - 1], to: n < at.length ? at[n] - 1 : days }
}

export function kind(name: string): Kind | undefined {
  if (/^\d{4}-\d\d-\d\d$/.test(name)) return 'day'
  if (week(name)) return 'week'
  if (/^\d{4}-\d\d$/.test(name)) return 'month'
  if (/^\d{4}$/.test(name)) return 'year'
  if (name === INDEX) return 'index'
}

/** 新しい順。index はいつも最後 */
export function newer(a: string, b: string): number {
  if (a === b) return 0
  if (a === INDEX) return 1
  if (b === INDEX) return -1
  return a > b ? -1 : 1
}

export function parent(name: string): string | undefined {
  switch (kind(name)) {
    case 'day': {
      const [y, m, d] = name.split('-').map(Number)
      const n = weeks(y, m).at.filter((a) => a <= d).length
      return `${name.slice(0, 7)}-w${n}`
    }
    case 'week': return name.slice(0, 7)
    case 'month': return name.slice(0, 4)
    case 'year': return INDEX
  }
}

/** 上のファイルの見出しに出す文字 */
export function label(name: string): string {
  switch (kind(name)) {
    case 'day': return name.slice(5)
    case 'month': return `${+name.slice(5)}月`
    case 'week': {
      const w = week(name)!
      return `第${name.slice(-1)}週（${w.m}/${w.from}〜${w.to}）`
    }
    case 'year': return `${name}年`
    default: return name
  }
}

/** ページの一番上に出す名前 */
export function title(name: string): string {
  switch (kind(name)) {
    case 'day': {
      const [y, m, d] = name.split('-').map(Number)
      return `${name}（${'日月火水木金土'[weekday(y, m, d)]}）`
    }
    case 'week': return `${name.slice(0, 4)}年${+name.slice(5, 7)}月 ${label(name)}`
    case 'month': return `${name.slice(0, 4)}年${label(name)}`
    case 'year': return `${name}年`
    default: return name
  }
}

export function today(t = new Date()): string {
  return `${pad(t.getFullYear(), 4)}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`
}
/** 行に付ける時刻（時差なし） */
export function stampNow(t = new Date()): string {
  return `${today(t)}T${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`
}
/** created に書く時刻（時差付き） */
export function now(t = new Date()): string {
  const o = -t.getTimezoneOffset()
  const a = Math.abs(o)
  return `${stampNow(t)}${o < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
}

/** 並べる時に使う、その終わりの日（index は、どの日より後ろ＝一番古い所） */
export function lastDay(name: string): string {
  switch (kind(name)) {
    case 'week': return `${name.slice(0, 7)}-${pad(week(name)!.to)}`
    case 'month': return `${name}-32`
    case 'year': return `${name}-13`
    case 'index': return ''
    default: return name
  }
}
