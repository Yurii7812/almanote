// 窓なし。Vim・Neovim を開いている間、スマホと合わせる（almanote-app --sync）。
// 合わせるスマホが無ければ、すぐ終わる。呼んだ側が終わると（標準入力が閉じると）終わる
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Config } from './config.ts'
import { Vault } from './files.ts'
import { SyncServer } from './sync.ts'

const h = homedir()
const conf = process.env.ALMANOTE_APP_CONFIG ?? join(
  process.platform === 'win32' ? process.env.APPDATA ?? join(h, 'AppData', 'Roaming') : process.platform === 'darwin' ? join(h, 'Library', 'Application Support') : process.env.XDG_CONFIG_HOME ?? join(h, '.config'), 'almanote-app')
const config = new Config(conf)
const vault = new Vault(await config.place() ?? join(h, 'almanote'))
const sync = new SyncServer(config, () => vault)
if (!await sync.start()) process.exit(0)
process.stdin.on('end', () => process.exit(0)).on('close', () => process.exit(0)).on('error', () => process.exit(0)).resume()
