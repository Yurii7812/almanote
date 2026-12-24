import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { EN, RU } from '../ui/words.ts'
/** t('…') の文と、一覧から渡す文 */
export function keys(): string[] {
  const out = new Set<string>()
  for (const f of readdirSync('ui').filter((x) => x.endsWith('.ts') && x !== 'words.ts')) {
    const s = readFileSync(`ui/${f}`, 'utf8')
    for (const m of s.matchAll(/\bt\('([^']+)'/g)) out.add(m[1])
    for (const m of s.matchAll(/\? t\('[^']+'\) : t\('([^']+)'\)/g)) out.add(m[1])
    for (const m of s.matchAll(/\['(?:day|week|month|year|all|journal|sum)', '([^']+)'\]/g)) out.add(m[1])
    for (const m of s.matchAll(/(?:week|month|year): \['([^']+)', '([^']+)'\]/g)) { out.add(m[1]); out.add(m[2]) }
  }
  return [...out]
}
test('英語とロシア語の訳が全部ある', () => {
  for (const [n, d] of [['EN', EN], ['RU', RU]] as const) expect(keys().filter((k) => !d[k]), n).toEqual([])
  for (const d of [EN, RU]) for (const [k, v] of Object.entries(d)) expect(v.match(/\{\d\}/g)?.sort() ?? [], k).toEqual(k.match(/\{\d\}/g)?.sort() ?? [])
})
