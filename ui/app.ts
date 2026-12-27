import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import { DEFAULTS, type Host, type Settings } from '../core/host.ts'
import * as J from '../core/journal.ts'
import { stampNow } from '../core/dates.ts'
import { Store, type Change } from '../core/store.ts'
import { wanting } from '../core/punct.ts'
import { wrap } from '../core/wrap.ts'
import { fill, h } from './dom.ts'
import { setLang, t } from './lang.ts'
import type { Links } from './render.ts'
import { PhoneSync } from './sync.ts'
import { WEB } from '../core/web.ts'

export interface View {
  el: HTMLElement
  /** ファイルが変わった時 */
  refresh?(): void | Promise<void>
  /** 書きかけをファイルに入れる */
  flush?(): Promise<void>
  /** ほかの画面へ行く時、窓を閉じる時に、仕上げてファイルに入れる */
  leave?(): Promise<void>
  /** 画面から外れる時 */
  close?(): void
  key?(e: KeyboardEvent): boolean
  shown?(): void
  /** 今見ている所。戻った時に、続きから見られるように */
  spot?(): unknown
  /** Ctrl＋↓ で下りる先 */
  child?(): string | undefined
  /** 今日に書く欄。end は、書いている日の最後尾を見せる */
  input?: { focus(): void; focused(): boolean; atEnd?(): boolean; end?(): void | Promise<void>; rule?(): void }
}
/** 画面の行き先。at は行の番号、id は目印 */
export type Place = { spot?: unknown } & (
  | { v: 'day'; name: string; at?: number; id?: string }
  | { v: 'upper'; name: string; focus?: string }
  /** moved = まとめる画面のまま、ほかの階層・日付から来た */
  | { v: 'sum'; name: string; child?: string; moved?: boolean }
  /** 網（webbing）。name は、横に出す所。file が無ければ新しい網 */
  | { v: 'web'; name: string; file?: string }
  | { v: 'ai'; name: string }
  | { v: 'search' } | { v: 'settings' } | { v: 'manual'; m: 'toc' | 'writing' } | { v: 'pair' })

/** 返事の相手。from は行の番号（検索から）、b は吹き出し */
export interface Reply { name: string; at: number; line: string; time?: string; id?: string }

export class App {
  host: Host
  store: Store
  settings: Settings = { ...DEFAULTS }
  state: Record<string, string> = {}
  /** 今書いている日。0時を過ぎても、区切るか開き直すまでは同じ日 */
  writing = dates.today()
  reply?: Reply
  root: HTMLElement
  view?: View
  here!: Place
  private past: Place[] = []
  private views: Record<string, (app: App, p: never) => View | Promise<View>>
  private turn = 0
  search = { q: '', scope: 'all' as 'all' | 'journal' | 'sum', pick: 0, top: 0 }
  onReply: () => void = () => {}
  /** スマホだけ：PC と合わせる */
  sync?: PhoneSync
  /** gb で、リンクを入れる所。text は選んだリンク */
  linking?: { name: string; pos: number; text?: string }

  constructor(host: Host, root: HTMLElement, views: Record<string, (app: App, p: never) => View | Promise<View>>) {
    this.host = host; this.root = root; this.views = views
    this.store = new Store(host)
  }
  get phone(): boolean { return this.host.platform === 'android' || innerWidth < 700 }
  get links(): Links {
    return { url: (f) => this.host.attachUrl(f), open: (to) => void this.openLink(to) }
  }
  async openLink(to: string): Promise<void> {
    const a = /^attachments\/([^/]+)$/.exec(to)
    if (a && WEB.test(a[1])) return this.go({ v: 'web', name: 'name' in this.here ? this.here.name : this.writing, file: a[1] })
    if (a) return this.host.openAttachment(a[1])
    const m = /^([0-9a-z-]+)\.md(?:#(r?\d+))?$/.exec(to)
    if (m && dates.kind(m[1])) return this.go(this.place(m[1], m[2]))
    return this.host.openUrl(to)
  }
  place(name: string, id?: string): Place { return dates.kind(name) === 'day' ? { v: 'day', name, id } : { v: 'upper', name } }

  async load(): Promise<void> {
    this.settings = { ...DEFAULTS, ...await this.host.settings() }
    this.state = await this.host.state()
    this.apply()
    if (this.host.platform === 'android' && this.host.side) { this.sync = new PhoneSync(this.host, this.store); await this.sync.load() }
    this.host.onDark?.(() => this.apply())
    this.host.onChange(() => { void this.view?.refresh?.(); this.sync?.soon() })
  }
  apply(): void {
    setLang(this.settings.lang)
    const r = document.documentElement
    r.dataset.size = this.settings.size
    const dark = this.host.dark?.()
    r.dataset.theme = this.settings.theme === 'system' && dark !== undefined ? (dark ? 'dark' : 'light') : this.settings.theme
    void this.host.bars?.(r.dataset.theme === 'dark')
    r.classList.toggle('no-time', !this.settings.time)
  }
  async set(s: Partial<Settings>): Promise<void> {
    Object.assign(this.settings, s)
    this.apply()
    await this.host.saveSettings(this.settings)
  }
  private stateTimer?: ReturnType<typeof setTimeout>
  remember(k: string, v: string): void {
    if (v) this.state[k] = v; else delete this.state[k]
    clearTimeout(this.stateTimer)
    this.stateTimer = setTimeout(() => void this.host.saveState(this.state), 250)
  }
  async flush(): Promise<void> {
    await this.view?.flush?.()
    await this.store.idle()
    clearTimeout(this.stateTimer)
    await this.host.saveState(this.state)
  }

  async show(p: Place): Promise<void> {
    const n = ++this.turn
    await this.view?.leave?.()
    await this.view?.flush?.()
    const v = await this.views[p.v](this, p as never)
    if (n !== this.turn) { v.close?.(); return }
    this.view?.close?.()
    this.view = v
    this.here = p
    document.body.classList.toggle('phone', this.phone)
    fill(this.root, v.el)
    v.shown?.()
  }
  /** 行き先へ。戻れるように、今の場所と見ていた所を積む */
  async go(p: Place, o: { replace?: boolean } = {}): Promise<void> {
    await this.view?.leave?.()
    if (this.here && !o.replace) { this.past.push({ ...this.here, ...(this.here.v === 'day' ? { id: undefined, at: undefined } : {}), spot: this.view?.spot?.() } as Place); if (this.past.length > 50) this.past.shift() }
    await this.show(p)
  }
  /** 戻る先が、今と同じ画面なら外す（まとめるから戻った時） */
  drop(v: Place['v'], name: string): Place | undefined {
    const l = this.past.at(-1)
    if (l && l.v === v && 'name' in l && l.name === name) return this.past.pop()
  }
  get canBack() { return this.past.length > 0 }
  async back(): Promise<boolean> {
    const p = this.past.pop()
    if (!p) return false
    await this.show(p)
    return true
  }
  /** 戻る。戻る先が無ければ今日へ */
  async leave(): Promise<void> { if (!await this.back()) await this.today() }
  /** 今日のジャーナルへ。日付が変わっていれば、新しい日になる */
  /** 練習の間だけ、別の置き場所で動かす。返ってきたものを呼ぶと元に戻る。設定は同じものを使う */
  async borrow(other: Host): Promise<() => Promise<void>> {
    await this.flush()
    const { host, store, state } = this
    const swap = async (h: Host, s: Store, t: Record<string, string>) => {
      this.host = h; this.store = s; this.state = t
      this.reply = undefined; this.spots.clear(); this.search = { q: '', scope: 'all', pick: 0, top: 0 }
      this.root.querySelectorAll('textarea').forEach((x) => { x.value = '' })
      await this.today()
    }
    await swap(other, new Store(other), {})
    return async () => { await this.flush(); await swap(host, store, state) }
  }
  async today(): Promise<void> {
    this.writing = dates.today()
    this.past = []
    await this.show({ v: 'day', name: this.writing })
  }

  /** Ctrl+J：入力欄へ移って最後尾を見せる。もうそこにいれば区切り。Ctrl+L：区切り。Ctrl+I：入力欄へ移るだけ */
  key(e: KeyboardEvent): boolean {
    const to = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'prev', ArrowRight: 'next' } as const)[e.key as 'ArrowUp']
    if (to && this.settings.arrows && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && ['day', 'upper', 'sum'].includes(this.here.v)) { void this.move(to); return true }
    if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing) return false
    const i = this.view?.input
    if (e.key === 'j') { void this.toEnd(!!i?.focused() && i.atEnd?.() === true); return true }
    if (!i) return false
    if (e.key === 'i') { i.focus(); return true }
    if (e.key === 'l') { void this.rule().then(() => { this.view?.input?.focus() }); return true }
    return false
  }
  private spots = new Map<string, unknown>()
  private moving = false
  /** Ctrl＋矢印：上・下の階層、同じ階層の前・次へ。まとめる画面では、開いたまま中身だけを入れ替える */
  async move(dir: 'up' | 'down' | 'prev' | 'next'): Promise<void> {
    if (this.moving) return
    this.moving = true
    try {
      const p = this.here
      if (p.v !== 'day' && p.v !== 'upper' && p.v !== 'sum') return
      const { name } = p, sum = p.v === 'sum'
      let to: string | undefined
      if (dir === 'up') to = dates.parent(name)
      else {
        const names = await this.store.names()
        if (dir === 'down') {
          to = dates.kind(name) === 'day' ? undefined : this.view?.child?.() ?? names.filter((n) => dates.parent(n) === name)[0]
          if (to && !names.includes(to) && to !== this.writing) to = undefined
        } else {
          const all = names.filter((n) => dates.kind(n) === dates.kind(name))
          if (!sum && dates.kind(name) === 'day' && !all.includes(this.writing)) all.unshift(this.writing)
          to = dir === 'prev' ? all.find((n) => n < name) : all.filter((n) => n > name).at(-1)
        }
      }
      if (!to) return
      await this.jump(to, dir === 'up' ? name : undefined, dir === 'down')
    } finally { this.moving = false }
  }
  /** 今と同じ種類の画面（見る・まとめる）で、ほかの階層・日付へ。back なら、前に見ていた所から */
  async jump(to: string, child?: string, back = false): Promise<void> {
    const p = this.here
    if (!('name' in p)) return
    const sum = p.v === 'sum', key = (n: string) => `${sum} ${n}`
    this.spots.set(key(p.name), this.view?.spot?.())
    const spot = back ? this.spots.get(key(to)) : undefined
    if (sum) return this.go({ v: 'sum', name: to, child, spot, moved: true }, { replace: true })
    return this.go(dates.kind(to) === 'day' ? { v: 'day', name: to, spot } : { v: 'upper', name: to, focus: child, spot }, { replace: dates.kind(to) === dates.kind(p.name) }) // 前・次は積まない（Neovim 版の gh・gl と同じ）
  }
  private async toEnd(there: boolean): Promise<void> {
    if (there) return this.rule()
    if (this.view?.input?.end) await this.view.input.end()
    else await this.go({ v: 'day', name: this.writing })
    this.view?.input?.focus()
  }

  // ---- 書く ----
  /** 句読点が足りなければ足す（改行も整える設定なら、改行と空行もここで決まる）。失敗したり、長くかかる時は undefined */
  async punct(text: string): Promise<string | undefined> {
    if (!this.settings.punct || !this.host.punct || !wanting(text, this.settings.wrap)) return
    const wait = new Promise<undefined>((ok) => setTimeout(() => ok(undefined), 8000))
    try { return await Promise.race([this.host.punct(text, this.settings.wrap), wait]) } catch (e) { console.error(e) }
  }

  /** 今日の一番下に入れる。見ている画面は動かさない */
  async send(text: string): Promise<void> {
    if (!/\S/.test(text)) return
    const now = stampNow(), name = this.writing, r = this.reply
    const dotted = await this.punct(text)
    const wrapped = dotted ?? (this.settings.wrap ? wrap(text) : text)
    let link = ''
    if (r) {
      let id = r.id
      let line = r.line
      if (!id && dates.kind(r.name) === 'day') {
        await this.store.editDay(r.name, (e) => {
          // 外で変わって行がずれていたら、同じ文・同じ時刻の行を探す
          let at = e[r.at]?.t === r.line && e[r.at]?.c === r.time ? r.at : e.findIndex((x) => x.t === r.line && x.c === r.time)
          if (at < 0) return e
          while (doc.isMark(e[at].t)) at++
          const j = e.findIndex((x) => x.t === doc.JOURNAL)
          if (at < j) { id = String(doc.item(e[at].t)?.id ?? '') || undefined; return e }
          const a = J.anchor(e, at)
          id = a.id
          return a.entries
        })
        line = doc.item(line)?.text ?? line
      }
      link = J.replyLine(line, r.name, id) + '\n'
    }
    await this.store.editDay(name, (e) => J.append(e, link + wrapped, now))
    this.setReply(undefined)
    this.changed()
    if (wrapped !== text) this.toast(dotted === undefined ? t('読みやすい所で改行しました') : t('読みやすく整えました'), t('戻す'), async () => {
      await this.store.editDay(name, (e) => {
        // 今入れた分をそのまま探して、元の行に戻す。その後に直されていたら触らない
        const want = (link + wrapped).trim().split('\n')
        const real = e.flatMap((x, i) => (doc.isMark(x.t) ? [] : [i]))
        for (let k = real.length - want.length; k >= 0; k--) {
          const at = real.slice(k, k + want.length)
          if (!want.every((l, i) => e[at[i]].t === l && (l === '' || e[at[i]].c === now))) continue
          return J.replaceBubble(e, { kind: 'bubble', from: at[0], to: at[at.length - 1] + 1, lines: want, at, time: now }, (link + text).trim())
        }
        return e
      })
      this.changed()
    })
  }
  setReply(r: Reply | undefined): void { this.reply = r; this.onReply() }
  /** 区切り。日付が変わっていたら、区切らずに新しい日へ */
  async rule(): Promise<void> {
    if (this.writing !== dates.today()) return this.today()
    if (this.here.v === 'day' && this.here.name === this.writing && this.view?.input?.rule) return this.view.input.rule()
    if (await this.store.read(this.writing) === null) return
    await this.store.editDay(this.writing, J.rule)
    this.changed()
  }
  async attach(files: { name: string; data: Uint8Array }[]): Promise<void> {
    for (const f of files) {
      const as = await this.host.attach(f.name, f.data)
      const img = /\.(png|jpe?g|gif|webp|bmp|avif|heic|svg|tiff?)$/i.test(as)
      const l = img ? `![](attachments/${as})` : `[${f.name.replace(/[[\]]/g, '_')}](attachments/${as})`
      await this.store.editDay(this.writing, (e) => J.append(e, l, stampNow()))
    }
    this.changed()
  }
  changed(): void { void this.view?.refresh?.() }
  async undo(c: Change): Promise<void> { await this.store.undo(c); this.changed() }

  private toastTimer?: ReturnType<typeof setTimeout>
  toast(text: string, action?: string, run?: () => void | Promise<void>): void {
    document.querySelector('.toast')?.remove()
    clearTimeout(this.toastTimer)
    const el = h('div', { class: 'toast', role: 'status' }, h('span', null, text), action && h('button', { type: 'button', onclick: () => { el.remove(); void run?.() } }, action))
    document.body.append(el)
    this.toastTimer = setTimeout(() => el.remove(), action ? 8000 : 4000)
  }
}
