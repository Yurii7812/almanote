import type { Keep, Side } from './sync.ts'
// 画面が OS に頼むこと。PC は Electron、スマホは Capacitor が同じ形で答える
export interface Settings {
  lang: 'ja' | 'en' | 'ru'
  size: 'small' | 'medium' | 'large' | 'huge'
  theme: 'light' | 'dark' | 'system'
  time: boolean
  write: 'chat' | 'page'
  sum: 'side' | 'chat'
  vim: boolean
  lines: number
  wrap: boolean
  /** 句読点の足りない長い行に、、。？を足す */
  punct: boolean
  /** チャットで、前の日も続けて見せるか */
  before: boolean
  /** Ctrl＋矢印で、上下の階層・前後の日付へ動く */
  arrows: boolean
  left: number // まとめる画面（左右）の、左の幅
  ai: string // 目次を頼む AI
}
export const DEFAULTS: Settings = {
  lang: 'ja', size: 'medium', theme: 'system', time: true, write: 'chat', sum: 'side', vim: false, lines: 30, wrap: true, punct: true, before: true, arrows: true, left: 0.5, ai: '',
}
export type Manual = 'toc' | 'writing'
/** PC と合わせているスマホ */
export interface Paired { phones: { id: string; name: string; last?: string }[] }
/** USB でつながっているスマホ。allowed = スマホで「許可」を押した。version = 入っている almanote */
export interface UsbPhone { serial: string; name: string; allowed: boolean; version?: string }

export interface Files {
  list(): Promise<string[]>
  read(name: string): Promise<string | null>
  /** 今の中身が was の時だけ書く。違っていたら false（書かない） */
  write(name: string, text: string, was: string | null): Promise<boolean>
  onChange(f: () => void): void
}
export interface Host extends Files {
  platform: 'desktop' | 'android'
  settings(): Promise<Partial<Settings>>
  saveSettings(s: Settings): Promise<void>
  /** 打ちかけの文など、アプリを閉じても残すもの */
  state(): Promise<Record<string, string>>
  saveState(s: Record<string, string>): Promise<void>
  /** 添付に置いて、付いた名前を返す */
  attach(name: string, data: Uint8Array): Promise<string>
  attachUrl(file: string): string
  /** 添付の中身 */
  attachment(file: string): Promise<Uint8Array>
  /** 添付を書き換える（網の画像だけに使う）。今の中身のハッシュが was の時だけ。違っていたら false */
  replace(file: string, data: Uint8Array, was: string): Promise<boolean>
  openAttachment(file: string): Promise<void>
  openUrl(url: string): Promise<void>
  /** 句読点の足りない行に足す */
  punct?(text: string, breaks?: boolean): Promise<string>
  copy(text: string): Promise<void>
  paste(): Promise<string>
  manual(m: Manual): Promise<string | null>
  saveManual(m: Manual, text: string | null): Promise<void>
  /** 置き場所の見せ方と、変える */
  place(): Promise<string>
  choosePlace(): Promise<boolean>
  openBackup(): Promise<void>
  /** 今の版、もっと新しい版、入れて開き直す */
  version?(): Promise<string>
  newVersion?(): Promise<string | null>
  update?(): Promise<void>
  /** PC だけ：スマホと合わせる */
  invite?(): Promise<string>
  uninvite?(): Promise<void>
  paired?(): Promise<Paired>
  forget?(id: string): Promise<void>
  /** USB でつながっているスマホ。adb が無ければ null */
  usbPhones?(): Promise<UsbPhone[] | null>
  /** 新しい版を入れる。now = 入っている版。'latest' = もう新しい、'key' = 違う鍵のものが入っている */
  usbInstall?(serial: string, now?: string): Promise<'ok' | 'latest' | 'key'>
  usbSync?(serial: string, pair: boolean): Promise<void>
  /** スマホだけ：PC と合わせる時に使う */
  side?: Side
  keep?: Keep
  phone?(): Promise<string>
  /** USB で PC から頼まれた組。1回だけ返る */
  asked?(): Promise<string | null>
  onAsked?(f: () => void): void
  post?(url: string, body: Uint8Array): Promise<Uint8Array>
  /** 同じ Wi-Fi の中で PC を探す。返事をした住所 */
  find?(port: number, ask: Uint8Array): Promise<string[]>
  /** スマホだけ：端末が暗いか、変わった時、上下の帯の色 */
  dark?(): boolean
  onDark?(f: () => void): void
  bars?(dark: boolean): Promise<void>
}
