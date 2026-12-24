// 合わせる画面。PC は QR を出し、スマホは読む
import { readPair } from '../core/wire.ts'
import jsQR from 'jsqr'
import qrcode from 'qrcode-generator'
import type { App, View } from './app.ts'
import { fill, h } from './dom.ts'
import { iconButton } from './head.ts'
import { t } from './lang.ts'
import * as dates from '../core/dates.ts'

/** 最後に合わせた時刻 */
export const when = (s: string | undefined): string => (s ? `${s.slice(0, 10) === dates.today() ? '' : `${s.slice(0, 10)} `}${s.slice(11, 16)}` : t('まだ'))

function qr(text: string): HTMLElement {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  const n = q.getModuleCount(), c = h('canvas', { width: n + 8, height: n + 8, class: 'qr', role: 'img', 'aria-label': 'QR' }), x = c.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, n + 8, n + 8); x.fillStyle = '#000'
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (q.isDark(i, j)) x.fillRect(j + 4, i + 4, 1, 1)
  return c
}

export async function pairView(app: App): Promise<View> {
  return app.sync ? phone(app) : desktop(app)
}

async function desktop(app: App): Promise<View> {
  const host = app.host, list = h('div'), usb = h('div'), code = await host.invite!()
  let closed = false, seen = ''
  const leave = () => void app.leave()
  const paint = async () => {
    const p = await host.paired!()
    if (closed || JSON.stringify(p) === seen) return
    seen = JSON.stringify(p)
    fill(list, p.phones.map((x) => h('div', { class: 'setrow' }, h('span', { class: 'grow' }, x.name || t('スマホ')), h('span', { class: 'val' }, `${t('最後に合わせた時刻')} ${when(x.last)}`),
      h('button', { type: 'button', class: 'btn', onclick: async () => { await host.forget!(x.id); await paint() } }, t('このスマホをやめる')))))
  }
  // ---- USB ----
  /** 押した仕事が動いている間は、描き直さない */
  let doing = false, shown = ''
  const cable = async () => {
    if (doing) return
    const [l, p] = await Promise.all([host.usbPhones!(), host.paired!()])
    const now = JSON.stringify([l, p])
    if (closed || doing || now === shown) return
    shown = now
    if (l === null) return void fill(usb, h('p', null, t('先に、PC に adb を入れてください（Linux：sudo apt install adb、Mac：brew install android-platform-tools、Windows：winget install Google.PlatformTools）')))
    if (!l.length) return void fill(usb, usbSteps())
    fill(usb, l.map((x) => {
      if (!x.allowed) return h('p', { role: 'status' }, t('スマホの画面に出ている「許可」を押してください。'))
      const note = h('p', { class: 'note', role: 'status' }), paired = p.phones.some((y) => y.name === x.name)
      const act = (label: string, busy: string, run: () => Promise<string>, dark = false) => h('button', { type: 'button', class: dark ? 'btn dark' : 'btn', onclick: async (e: Event) => {
        const all = [...(e.currentTarget as HTMLElement).parentElement!.querySelectorAll('button')]
        doing = true
        all.forEach((b) => { b.disabled = true })
        note.textContent = busy
        try { note.textContent = await run() } catch (e) { console.warn(e); note.textContent = t('うまくいきませんでした: {0}', String((e as Error).message ?? e)) }
        all.forEach((b) => { b.disabled = false })
        // 結果を読めるように、変わった所だけを次に描き直す
        shown = JSON.stringify([await host.usbPhones!(), await host.paired!()])
        doing = false
      } }, label)
      const sync = async () => { await host.usbSync!(x.serial, !paired); return paired ? t('スマホの almanote を開きました。') : t('スマホの画面で「合わせる」を押してください。') }
      const put = async () => {
        const r = await host.usbInstall!(x.serial, x.version)
        if (r === 'latest') return t('今のが最新です')
        if (r === 'key') return t('違う作り方の almanote が入っているので、入れられません。スマホのを消してから、もう一度押してください（書いたものは残ります）。')
        return x.version ? t('新しくしました') : sync()
      }
      return h('div', { class: 'usb' }, h('div', { class: 'setrow' }, h('span', { class: 'grow' }, x.name || t('スマホ')), h('span', { class: 'val' }, x.version ?? t('アプリはまだ入っていません'))),
        h('div', { class: 'row' }, x.version
          ? [act(paired ? t('今すぐ合わせる') : t('この PC と合わせる'), t('合わせています…'), sync, true), act(t('アプリを新しくする'), t('入れています…'), put)]
          : act(t('アプリを入れる'), t('入れています…'), put, true)), note)
    }))
  }
  const watch = setInterval(() => void cable(), 2500)
  void cable()
  const timer = setInterval(() => void paint(), 1500)
  await paint()
  return {
    el: h('div', { class: 'screen settings' }, h('header', { class: 'top' }, h('h1', { class: 'grow' }, t('スマホと合わせる')), iconButton('close', t('閉じる'), leave)),
      h('main', { class: 'scroll' }, h('div', { class: 'pair' }, list, h('h2', null, 'USB'), usb, h('h2', null, t('同じWi-Fi')), qr(code), h('p', null, t('スマホの almanote の設定で「PCと合わせる」を押して、これを読んでください。同じ Wi-Fi で使えます。'))))),
    close() { closed = true; clearInterval(timer); clearInterval(watch); void host.uninvite!() },
    key(e) { if (e.key === 'Escape') { leave(); return true } return false },
  }
}
const usbSteps = () => h('ol', null, [
  t('スマホの「設定」→「デバイス情報」で「ビルド番号」を7回押す'),
  t('「設定」→「システム」→「開発者向けオプション」で「USB デバッグ」をオンにする'),
  t('USB でつなぎ、スマホに出る「許可」を押す'),
].map((x) => h('li', null, x)))

async function phone(app: App): Promise<View> {
  const s = app.sync!, box = h('div', { class: 'pair' })
  let stream: MediaStream | undefined, stop = false
  const off = () => { stop = true; stream?.getTracks().forEach((x) => x.stop()); stream = undefined }
  const leave = () => void app.leave()
  const scan = async () => {
    const note = h('p', { role: 'status' }, t('PC の almanote の設定で「スマホと合わせる」を開いて、出てきた QR を写してください。'))
    const video = h('video', { class: 'cam', playsinline: true })
    video.muted = true
    fill(box, video, note)
    stop = false
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })
      if (stop) return off()
      video.srcObject = stream
      await video.play()
    } catch (e) {
      console.warn(e)
      fill(box, h('p', null, t('カメラが使えません。スマホの設定で、almanote にカメラを許してください。')), h('button', { type: 'button', class: 'btn', onclick: () => void scan() }, t('もう一度')))
      return
    }
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true })!
    while (!stop) {
      await new Promise((r) => setTimeout(r, 120))
      if (stop || !video.videoWidth) continue
      const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight))
      c.width = video.videoWidth * k; c.height = video.videoHeight * k
      x.drawImage(video, 0, 0, c.width, c.height)
      const q = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' })
      if (!q?.data) continue
      if (await s.join(q.data)) { off(); paint(); return }
      fill(note, t('これは almanote の QR ではありません。'))
    }
  }
  const paint = () => {
    const p = s.status
    if (!p) return
    const e = p.error
    fill(box, h('div', { class: 'setrow' }, h('span', { class: 'grow' }, p.name || 'PC'), h('span', { class: 'val' }, p.running ? t('合わせています…') : `${t('最後に合わせた時刻')} ${when(p.last)}`)),
      e && !p.running && h('p', { class: 'why', role: 'status' }, e.why === 'far' ? t('PC に届きません。PC で almanote を開き、同じ Wi-Fi にしてください。') : e.text),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn dark', disabled: p.running, onclick: () => void s.now() }, t('今すぐ合わせる')),
        h('button', { type: 'button', class: 'btn', onclick: async () => { await s.leave(); await app.leave() } }, t('この PC をやめる'))))
  }
  s.onChange = paint
  return {
    el: h('div', { class: 'screen settings' }, h('header', { class: 'top' }, iconButton('back', t('戻る'), leave), h('h1', null, t('PCと合わせる'))), h('main', { class: 'scroll' }, box)),
    shown() { if (s.status) paint(); else void scan() },
    close() { off(); s.onChange = () => {} },
  }
}

/** USB でつないだ PC から「合わせる」と頼まれた。ほかのアプリも頼めてしまうので、必ず本人に聞く */
export async function asked(app: App): Promise<void> {
  const text = await app.host.asked?.(), p = text ? readPair(text) : undefined
  if (!p || !app.sync) return
  let done = () => {}
  const d = h('dialog', { class: 'ask', onclose: () => { d.remove(); done() } }, h('p', null, t('「{0}」と合わせますか？ 書いたものが、この PC と同じになるように、行き来します。', p.name || 'PC')),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, t('やめる')),
      h('button', { type: 'button', class: 'btn dark', onclick: async () => {
        // PC で使っている人なので、最初の案内は出さない
        app.remember('began', '1')
        document.querySelector('dialog.first')?.remove()
        d.close()
        await app.sync!.join(text!); await app.go({ v: 'pair' }) } }, t('合わせる'))))
  document.querySelector<HTMLDialogElement>('dialog.ask')?.close()
  document.body.append(d)
  d.showModal()
  await new Promise<void>((f) => { done = f })
}
