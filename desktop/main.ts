import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promises as fs } from 'node:fs'
import type { Manual, Settings } from '../core/host.ts'
import { Config } from './config.ts'
import { Vault } from './files.ts'
import { SyncServer } from './sync.ts'
import * as phone from './phone.ts'
import { punct } from './punct.ts'
import * as update from './update.ts'

app.setName('almanote-app')
if (process.env.ALMANOTE_APP_CONFIG) app.setPath('userData', process.env.ALMANOTE_APP_CONFIG)
const HEADLESS = process.env.ALMANOTE_HEADLESS === '1' // 試験の時。窓を出さない
if (process.platform === 'linux' && !HEADLESS) { // Wayland で日本語入力（fcitx5 など）を使う
  app.commandLine.appendSwitch('enable-wayland-ime')
  app.commandLine.appendSwitch('wayland-text-input-version', '3')
}
protocol.registerSchemesAsPrivileged([{ scheme: 'vault', privileges: { standard: true, secure: true, stream: true } }])

const config = new Config(app.getPath('userData'))
let vault: Vault
let win: BrowserWindow | undefined
const sync = new SyncServer(config, () => vault)

function changed() { win?.webContents.send('changed') }
async function open(dir: string) {
  await fs.mkdir(dir, { recursive: true })
  vault?.close()
  vault = new Vault(dir)
  vault.onChange(changed)
  config.backup(dir).catch((e) => console.error('控えを取れませんでした', e))
}
const short = (p: string) => (p === homedir() || p.startsWith(homedir() + '/') ? '~' + p.slice(homedir().length) : p)

// 開いてもよいもの。プログラムやページは、開かずに置き場所を見せる
const SAFE = /\.(png|jpe?g|gif|webp|bmp|avif|heic|tiff?|pdf|txt|md|csv|docx?|xlsx?|pptx?|od[tsp]|mp3|m4a|wav|ogg|flac|mp4|mov|webm|mkv|zip|epub)$/i
const host = {
  list: () => vault.list(),
  read: (n: string) => vault.read(n),
  write: (n: string, t: string, was: string | null) => vault.write(n, t, was),
  attach: (n: string, d: Uint8Array) => vault.attach(n, d),
  attachment: (f: string) => fs.readFile(vault.attachPath(f)),
  replace: (f: string, d: Uint8Array, was: string) => vault.attachWrite(f, 0, d, true, was),
  settings: () => config.settings(),
  saveSettings: async (s: Settings) => { nativeTheme.themeSource = s.theme; await config.save(s) },
  state: () => config.state(),
  saveState: (s: Record<string, string>) => config.saveState(s),
  openAttachment: async (f: string) => { const p = vault.attachPath(f); if (SAFE.test(f)) await shell.openPath(p); else shell.showItemInFolder(p) },
  openUrl: async (u: string) => { if (/^(https?|mailto):/i.test(u)) await shell.openExternal(u) },
  copy: (t: string) => clipboard.writeText(t),
  paste: () => clipboard.readText(),
  punct,
  manual: (m: Manual) => config.manual(m),
  saveManual: (m: Manual, t: string | null) => config.saveManual(m, t),
  place: () => short(vault.dir),
  choosePlace: async () => {
    const r = await dialog.showOpenDialog(win!, { defaultPath: vault.dir, properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || !r.filePaths[0] || r.filePaths[0] === vault.dir) return false
    await config.save({ dir: r.filePaths[0] })
    await open(r.filePaths[0])
    return true
  },
  openBackup: async () => { const d = join(config.dir, 'backup'); await fs.mkdir(d, { recursive: true }); await shell.openPath(d) },
  invite: () => sync.invite(),
  uninvite: () => sync.uninvite(),
  paired: () => sync.paired(),
  forget: (id: string) => sync.forget(id),
  usbPhones: () => phone.phones(),
  usbInstall: async (serial: string, now?: string) => {
    const apk = await update.apk(now)
    if (!apk) return 'latest'
    try { return await phone.install(serial, apk.file) } finally { await fs.rm(apk.dir, { recursive: true, force: true }) }
  },
  usbSync: (serial: string, pair: boolean) => sync.usb(serial, pair),
  version: () => app.getVersion(),
  newVersion: () => update.check(app.getVersion()),
  update: async () => { await update.install(); setTimeout(() => win?.close(), 50) },
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus() })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => sync.close())
  app.whenReady().then(async () => {
    const s = await config.settings()
    nativeTheme.themeSource = s.theme ?? 'system'
    await open(await config.place() ?? join(homedir(), 'almanote'))
    sync.start().catch((e) => console.error('スマホと合わせる口を開けませんでした', e))
    protocol.handle('vault', async (r) => {
      const u = new URL(r.url)
      try {
        const p = vault.attachPath(decodeURIComponent(u.pathname.slice(1)))
        await fs.access(p)
        return await net.fetch(pathToFileURL(p).href, { headers: r.headers })
      } catch { return new Response('', { status: 404 }) }
    })
    ipcMain.handle('host', (e, name: string, ...a: unknown[]) => {
      if (e.sender !== win?.webContents || !Object.hasOwn(host, name)) throw new Error('使えません')
      return (host as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...a)
    })
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
    win = new BrowserWindow({
      width: 1280, height: 800, minWidth: 360, minHeight: 480, show: !HEADLESS || !process.env.WAYLAND_DISPLAY, title: 'almanote',
      icon: join(import.meta.dirname, 'icon.png'),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#111111' : '#ffffff',
      webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling: !HEADLESS },
    })
    win.webContents.setWindowOpenHandler(({ url }) => { void host.openUrl(url); return { action: 'deny' } })
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    // 閉じる前に、書きかけを全部ファイルに入れる
    let done = false
    win.on('close', (e) => {
      if (done) return
      e.preventDefault()
      win!.webContents.send('closing')
      setTimeout(() => { done = true; win?.destroy() }, 4000)
    })
    ipcMain.on('closed', () => { done = true; win?.close() })
    win.on('closed', () => { win = undefined })
    await win.loadFile(join(import.meta.dirname, 'index.html'))
    // 配る前の確かめ：画面が出たら終わる
    if (process.env.ALMANOTE_SMOKE) {
      const ok = await win.webContents.executeJavaScript("new Promise((f) => { let n = 0; const t = setInterval(() => { if (document.querySelector('.composer') || ++n > 100) { clearInterval(t); f(n <= 100) } }, 100) })")
      process.stdout.write(ok ? `smoke ok ${app.getVersion()}\n` : 'smoke ng\n')
      app.exit(ok ? 0 : 1)
    }
  })
}
