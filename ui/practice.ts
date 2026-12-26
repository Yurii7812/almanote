// 最初の起動と練習。読ませるのではなく、本当にやると次へ進む。
// 練習で書いたものはメモリの中だけに置き、本人の置き場所には触らない
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import type { Host, Settings } from '../core/host.ts'
import * as J from '../core/journal.ts'
import * as stamp from '../core/stamp.ts'
import { filled, toText } from '../core/text.ts'
import type { App } from './app.ts'
import { choice, iconButton } from './head.ts'
import { h } from './dom.ts'
import { t } from './lang.ts'

/** 前の日の見本。週の練習で読む */
function sample(): Map<string, string> {
  const files = new Map<string, string>(), d = new Date(`${dates.today()}T12:00:00`)
  for (const [back, toc, ...say] of [[2, t('傘は持たない'), t('うーん、傘どうしよう。'), t('まあ荷物になるくらいなら、濡れてもいいか。')], [1, t('りんごは週末に買う'), t('りんごが安かった。'), t('でも今日は荷物が多いから、週末にしよう。')]] as [number, string, ...string[]][]) {
    const day = new Date(d); day.setDate(d.getDate() - back)
    const n = dates.today(day), e = say.reduce((x, s, i) => J.append(x, s, `${n}T09:0${i}:00`), stamp.parse(doc.newDay(n, `${n}T09:00:00+09:00`)))
    files.set(n, toText(stamp.join(J.withMarks(e, (l) => doc.setToc(doc.ensureMarks(l), [{ id: 1, ind: '', text: toc }])))))
  }
  return files
}
function pretend(real: Host): Host {
  const files = sample(), shots = new Map<string, string>(), data = new Map<string, Uint8Array>()
  return {
    ...real,
    list: async () => [...files.keys()],
    read: async (n) => files.get(n) ?? null,
    write: async (n, text, was) => { if ((files.get(n) ?? null) !== was) return false; files.set(n, text); return true },
    onChange: () => {},
    state: async () => ({}), saveState: async () => {},
    attach: async (n, d) => { let as = n; for (let i = 2; data.has(as); i++) as = n.replace(/(\.[^.]*)?$/, `-${i}$1`); data.set(as, d); shots.set(as, URL.createObjectURL(new Blob([d as Uint8Array<ArrayBuffer>]))); return as },
    attachUrl: (f) => shots.get(f) ?? '', attachment: async (f) => data.get(f)!, replace: async (f, d) => { data.set(f, d); return true }, openAttachment: async () => {},
    choosePlace: async () => false,
  }
}

interface Step { text: string; done(): Promise<boolean> | boolean }
function steps(app: App): Step[] {
  const today = app.writing, week = dates.parent(today)!, pc = !app.phone
  const said = async () => J.bubbles(await app.store.entries(today) ?? [])
  const at = (v: string) => app.here.v === v && 'name' in app.here ? app.here.name : undefined
  return [
    { text: t('何でもいいので、書いて送ってください。'), done: async () => (await said()).filter((b) => b.kind === 'bubble').length >= 1 },
    { text: t('もう少し書いてみてください。考えがまとまっていなくて大丈夫です。'), done: async () => (await said()).filter((b) => b.kind === 'bubble').length >= 3 },
    { text: pc ? t('話が変わる時は、入力欄の左の線のアイコンか Ctrl+L で区切ります。') : t('話が変わる時は、入力欄の左の線のアイコンで区切ります。'), done: async () => (await said()).some((b) => b.kind === 'rule') },
    { text: t('右上の、本のアイコンを押してください。まとめる画面です。'), done: () => at('sum') === today },
    { text: pc ? t('左を読みながら、右に短く一言で書いてください。') : t('上を読みながら、下に短く一言で書いてください。'), done: async () => doc.parse(await app.store.lines(today) ?? []).items.some((x) => filled(x.text)) },
    { text: t('終わったら、同じアイコンをもう一度押すと戻ります。'), done: () => at('day') !== undefined },
    { text: t('上の「週」を押してください。日 → 週 → 月 → 年 と、上へ行くほど短くなります。'), done: () => at('upper') === week },
    { text: t('ここでも、同じアイコンでまとめます。その日の結論を1行書いてください。'), done: async () => { const l = await app.store.lines(week) ?? []; return doc.sections(l).some((s) => doc.sectionBody(l, s.name).some(filled)) } },
    { text: pc ? t('「日」に戻って、前に書いた吹き出しに重ねると出る矢印で、返事をしてみてください。') : t('「日」に戻って、前に書いた吹き出しを左へなでて、返事をしてみてください。'), done: async () => (await said()).some((b) => b.kind === 'bubble' && b.quote) },
  ]
}

/** 練習する。終わるか、やめると、本物の置き場所に戻る */
export async function practice(app: App): Promise<void> {
  const back = await app.borrow(pretend(app.host))
  const list = steps(app), text = h('p', { class: 'grow', role: 'status' }), no = h('span', { class: 'at' })
  const tip = h('div', { class: 'tip' }, no, text, iconButton('close', t('練習をやめる'), () => void end()))
  let k = 0, stop = false
  const end = async () => { if (stop) return; stop = true; clearInterval(timer); tip.remove(); document.body.classList.remove('practice'); await back() }
  const paint = () => {
    no.textContent = `${Math.min(k + 1, list.length)} / ${list.length}`
    if (k < list.length) { text.textContent = list[k].text; return }
    text.textContent = t('これで一通りです。')
    const pair = !!(app.host.invite || (app.sync && !app.sync.status))
    tip.replaceChildren(text, ...(pair ? [h('button', { type: 'button', class: 'btn', onclick: async () => { await end(); await app.go({ v: 'pair' }) } }, app.phone && app.sync ? t('PCと合わせる') : t('スマホと合わせる'))] : []),
      h('button', { type: 'button', class: 'btn dark', onclick: () => void end() }, t('書き始める')))
  }
  let busy = false
  const timer = setInterval(() => void (async () => {
    if (busy || stop || k >= list.length) return
    busy = true
    try { if (await list[k].done()) { k++; if (!stop) paint() } } finally { busy = false }
  })(), 350)
  paint()
  document.body.classList.add('practice')
  document.body.append(tip)
  await app.today()
}

/** まだ何も書いていない人の、最初の1画面。知っている人は、そのまま書き始められる */
export async function first(app: App): Promise<void> {
  if (app.state.began || (await app.store.names()).length) return
  const l = navigator.language.slice(0, 2)
  await app.set({ lang: (l === 'ja' || l === 'ru' ? l : 'en') as Settings['lang'] })
  await new Promise<void>((ok) => {
    const d = h('dialog', { class: 'first', oncancel: (e: Event) => { e.preventDefault(); void go(false) } })
    const go = async (learn: boolean) => { app.remember('began', '1'); d.close(); d.remove(); if (learn) await practice(app); ok() }
    const paint = () => d.replaceChildren(h('h1', null, 'almanote'),
      choice([{ v: 'ja' as const, label: '日本語' }, { v: 'en' as const, label: 'English' }, { v: 'ru' as const, label: 'Русский' }], app.settings.lang, (v) => void app.set({ lang: v }).then(paint)),
      h('p', null, t('使い方を、実際に書きながら練習できます（5分くらい）。練習で書いたものは残りません。')),
      h('button', { type: 'button', class: 'btn dark', onclick: () => void go(true) }, t('練習する')),
      h('button', { type: 'button', class: 'btn', onclick: () => void go(false) }, t('知っているので、すぐ書き始める')))
    paint()
    document.body.append(d)
    d.showModal()
  })
}
