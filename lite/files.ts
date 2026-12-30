// ファイルの上の目次の形と、中で扱う形を、読み書きの境目で変える
import { fromDisk, toDisk } from '../core/disk.ts'
import type { Files } from '../core/host.ts'

export function inner(f: Files): Files {
  // 前の形のまま残っているファイルは、比べる時にそのままの中身が要る
  const raw = new Map<string, string>()
  return {
    list: () => f.list(),
    async read(name) {
      const t = await f.read(name)
      if (t === null) return null
      const i = fromDisk(t)
      raw.set(name, t)
      return i
    },
    async write(name, text, was) {
      const now = await f.read(name)
      if ((now === null ? null : fromDisk(now)) !== was) return false
      return f.write(name, toDisk(text), now)
    },
    onChange: (g) => f.onChange(g),
  }
}
