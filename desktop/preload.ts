import { contextBridge, ipcRenderer, webUtils } from 'electron'
const call = (name: string) => (...a: unknown[]) => ipcRenderer.invoke('host', name, ...a)
const NAMES = ['list', 'read', 'write', 'settings', 'saveSettings', 'state', 'saveState', 'attach', 'attachment', 'replace', 'openAttachment', 'openUrl', 'copy', 'paste', 'punct',
  'manual', 'saveManual', 'place', 'choosePlace', 'openBackup', 'version', 'newVersion', 'update', 'invite', 'uninvite', 'paired', 'forget', 'usbPhones', 'usbInstall', 'usbSync'] as const
contextBridge.exposeInMainWorld('host', {
  platform: 'desktop',
  ...Object.fromEntries(NAMES.map((n) => [n, call(n)])),
  attachUrl: (f: string) => `vault://attachments/${encodeURIComponent(f)}`,
  onChange: (f: () => void) => { ipcRenderer.on('changed', () => f()) },
  onClose: (f: () => Promise<void>) => { ipcRenderer.on('closing', () => { f().finally(() => ipcRenderer.send('closed')) }) },
  pathOf: (f: File) => webUtils.getPathForFile(f),
})
