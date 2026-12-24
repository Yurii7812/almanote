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
  left: number // まとめる画面（左右）の、左の幅
  ai: string // 目次を頼む AI
}
export const DEFAULTS: Settings = {
  lang: 'ja', size: 'medium', theme: 'system', time: true, write: 'chat', sum: 'side', vim: false, lines: 30, wrap: true, left: 0.5, ai: '',
}
export type Manual = 'toc' | 'writing'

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
  openAttachment(file: string): Promise<void>
  openUrl(url: string): Promise<void>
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
  /** スマホだけ：端末が暗いか、変わった時、上下の帯の色 */
  dark?(): boolean
  onDark?(f: () => void): void
  bars?(dark: boolean): Promise<void>
}
