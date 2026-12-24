// 画面の言葉。日本語をそのまま鍵にする。ファイルの中の「# 目次」などは変えない
import type { Settings } from '../core/host.ts'
import * as dates from '../core/dates.ts'
import { EN, RU } from './words.ts'

let lang: Settings['lang'] = 'ja'
export function setLang(l: Settings['lang']): void { lang = l; document.documentElement.lang = l }
export const getLang = () => lang
/** 訳。{0} {1} に入れる */
export function t(s: string, ...a: (string | number)[]): string {
  const w = (lang === 'en' ? EN : lang === 'ru' ? RU : undefined)?.[s] ?? s
  return w.replace(/\{(\d)\}/g, (_, i) => String(a[+i]))
}
const loc = () => (lang === 'en' ? 'en-US' : 'ru-RU')
const utc = (n: string) => new Date(`${n}T00:00:00Z`)
const fmt = (n: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(loc(), { ...o, timeZone: 'UTC' }).format(utc(n))

/** 12月24日（木） */
export function dayName(n: string, week = true): string {
  const [, m, d] = n.split('-').map(Number)
  if (lang === 'ja') return `${m}月${d}日${week ? dates.title(n).slice(-3) : ''}`
  return fmt(n, { month: 'short', day: 'numeric', ...(week ? { weekday: 'short' } : {}) })
}
export function weekday(n: string): string { return lang === 'ja' ? dates.title(n).slice(-2, -1) : fmt(n, { weekday: 'short' }) }
function month(n: string, long = false): string { return lang === 'ja' ? `${+n.slice(5, 7)}月` : fmt(`${n.slice(0, 7)}-01`, { month: long ? 'long' : 'short' }) }
/** 見出しに出す名前（主と、添える範囲） */
export function name(n: string): { main: string; sub?: string } {
  switch (dates.kind(n)) {
    case 'day': return { main: dayName(n) }
    case 'week': {
      const [, no, range] = /^第(\d)週（(.*)）$/.exec(dates.label(n))!
      return { main: `${month(n)} ${t('第{0}週', no)}`, sub: range }
    }
    case 'month': return { main: lang === 'ja' ? dates.title(n) : `${month(n, true)} ${n.slice(0, 4)}` }
    case 'year': return { main: lang === 'ja' ? `${n}年` : n }
    default: return { main: 'index' }
  }
}
/** 上の層の見出しに出す、短い名前 */
export function short(n: string): string {
  switch (dates.kind(n)) {
    case 'week': return t('第{0}週', n.slice(-1))
    case 'month': return month(n)
    default: return name(n).main
  }
}
