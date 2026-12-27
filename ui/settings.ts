import type { Settings } from '../core/host.ts'
import type { App, Place, View } from './app.ts'
import { popup } from './day.ts'
import { h } from './dom.ts'
import { backButton, choice } from './head.ts'
import { t } from './lang.ts'
import { when } from './pair.ts'
import { practice } from './practice.ts'

export async function settingsView(app: App, p: Extract<Place, { v: 'settings' }>): Promise<View> {
  const s = app.settings
  const again = () => app.go({ v: 'settings', spot: app.view?.spot?.() }, { replace: true })
  const place = await app.host.place()
  const row = (label: string, ...right: (Node | string)[]) => h('div', { class: 'setrow' }, h('span', { class: 'grow' }, label), ...right)
  /** 選ぶもの。PC は並べ、スマホは今の値だけを出して、押すと選ぶ */
  const pick = <K extends keyof Settings>(label: string, k: K, items: [Settings[K], string][], redraw = false): HTMLElement => {
    const set = async (v: Settings[K]) => { await app.set({ [k]: v } as Partial<Settings>); if (redraw || app.phone) await again() }
    if (!app.phone) return row(label, choice(items.map(([v, l]) => ({ v, label: l })), s[k], (v) => void set(v), label))
    const now = items.find(([v]) => v === s[k])?.[1] ?? String(s[k])
    return h('button', { type: 'button', class: 'setrow', onclick: (e: MouseEvent) => popup(e.clientX, e.clientY, items.map(([v, l]) => [l, () => void set(v)])) }, h('span', { class: 'grow' }, label), h('span', { class: 'val' }, now))
  }
  const act = (label: string, value: string, run: () => void) => app.phone
    ? h('button', { type: 'button', class: 'setrow', onclick: run }, h('span', { class: 'grow' }, label), h('span', { class: 'val' }, value))
    : row(label, h('button', { type: 'button', class: 'btn', onclick: run, 'aria-label': label }, value))
  const h2 = (x: string) => h('h2', null, x)
  const on = (a: string, b: string): [boolean, string][] => [[true, a], [false, b]]

  const looks = [h2(t('見た目')),
    pick(t('文字の大きさ'), 'size', [['small', t('小')], ['medium', t('中')], ['large', t('大')], ['huge', t('特大')]]),
    pick(t('明るさ'), 'theme', [['light', t('明るい')], ['dark', t('暗い')], ['system', app.host.platform === 'android' ? t('端末に合わせる') : t('PCに合わせる')]]),
    pick(t('書いた時刻'), 'time', on(t('出す'), t('隠す'))),
    pick(t('言語'), 'lang', [['ja', '日本語'], ['en', 'English'], ['ru', 'Русский']], true)]
  const shape = [h2(app.phone ? t('書く') : t('形')),
    !app.phone && pick(t('書く時'), 'write', [['chat', t('チャット')], ['page', t('ページ')]]),
    pick(t('前の日も続けて見せる'), 'before', on(t('出す'), t('隠す'))),
    !app.phone && pick(t('まとめる時'), 'sum', [['side', t('左右')], ['chat', t('チャット')]]),
    !app.phone && pick(t('ページでVimのキーを使う'), 'vim', on(t('使う'), t('使わない'))),
    !app.phone && pick(t('Ctrl＋矢印で移動'), 'arrows', on(t('使う'), t('使わない'))),
    pick(t('話した言葉の改行'), 'wrap', on(t('自動'), t('しない'))),
    pick(t('句読点を足す'), 'punct', on(t('自動'), t('しない')))]
  const pc = app.sync?.status
  const where = [h2(t('置き場所と同期')),
    act(t('置き場所'), place, async () => { if (await app.host.choosePlace()) { app.toast(t('置き場所を変えました。前の中身は、前の所にそのままあります')); await app.today() } }),
    act(t('控え（30日分）'), t('開く'), () => void app.host.openBackup())]
  if (app.sync || app.host.invite) where.splice(2, 0, act(app.phone ? t('PCと合わせる') : t('スマホと合わせる'), !app.phone ? t('開く') : pc ? pc.error ? t('合っていません') : when(pc.last) : t('USB・同じWi-Fi'), () => void app.go({ v: 'pair' })))
  const manuals = [h2(t('マニュアル（AIが読む決まり）')),
    act(t('目次のマニュアル'), t('開く'), () => void app.go({ v: 'manual', m: 'toc' })),
    act(t('書き方のマニュアル'), t('開く'), () => void app.go({ v: 'manual', m: 'writing' }))]
  // 新しい版：確かめる → あれば、入れて開き直す
  const now = await app.host.version?.()
  const update = h('button', { type: 'button', class: app.phone ? 'val' : 'btn', 'aria-label': t('新しい版') }, t('確かめる'))
  update.addEventListener('click', async () => {
    update.disabled = true
    update.textContent = t('確かめています…')
    try {
      const v = await app.host.newVersion!()
      if (!v) { update.textContent = t('今のが最新です'); return }
      update.textContent = t('{0} を入れる', v)
      update.disabled = false
      update.addEventListener('click', async (e) => {
        e.stopImmediatePropagation()
        update.disabled = true
        update.textContent = t('入れています…')
        try { await app.flush(); await app.host.update!() } catch (x) { fail(x) }
      }, { capture: true, once: true })
    } catch (x) { fail(x) }
  })
  const fail = (x: unknown) => { console.warn(x); update.textContent = t('確かめる'); update.disabled = false; app.toast(t('新しい版を取ってこられませんでした')) }
  const about = now ? [h2(t('使い方')), act(t('練習'), t('始める'), () => void practice(app)), row(`${t('新しい版')}（${t('今は {0}', now)}）`, update)] : []
  const leave = () => void app.leave()
  const el = h('div', { class: 'screen settings' },
    h('header', { class: 'top' }, backButton(app, leave), h('h1', null, t('設定'))),
    h('main', { class: 'scroll' }, h('div', { class: 'cols' }, ...(app.phone ? [h('div', null, looks, manuals, shape, where, about)] : [h('div', null, looks, shape), h('div', null, where, manuals, about)]))))
  const scroll = el.querySelector('.scroll')!
  return { el, spot: () => scroll.scrollTop, shown() { scroll.scrollTop = p.spot as number ?? 0 }, key(e) { if (e.key === 'Escape') { leave(); return true } return false } }
}
