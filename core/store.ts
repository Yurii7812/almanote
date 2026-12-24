// 読む・書く。書く時はいつも「今のファイル」を読み直して、そこに変更を入れる。
// 外（Neovim 版・AI・同期）が同時に書いていても、その言葉を消さない
import * as dates from './dates.ts'
import * as doc from './doc.ts'
import type { Files } from './host.ts'
import { mergeFile, renumber, rewrite } from './merge.ts'
import type { Entry } from './stamp.ts'
import * as stamp from './stamp.ts'
import { toLines, toText } from './text.ts'

export interface Change { name: string; before: string | null; after: string }

export class Store {
  private queue: Promise<unknown> = Promise.resolve()
  private files: Files
  constructor(files: Files) { this.files = files }

  /** 名前の並び（新しい順） */
  async names(): Promise<string[]> {
    return (await this.files.list()).filter((n) => dates.kind(n)).sort(dates.newer)
  }
  read(name: string): Promise<string | null> { return this.files.read(name) }
  async entries(name: string): Promise<Entry[] | undefined> {
    const t = await this.files.read(name)
    return t === null ? undefined : stamp.parse(toLines(t))
  }
  async lines(name: string): Promise<string[] | undefined> {
    const e = await this.entries(name)
    return e && stamp.texts(e)
  }

  /** 順番に1つずつ */
  private turn<T>(f: () => Promise<T>): Promise<T> {
    const p = this.queue.then(f, f)
    this.queue = p.catch(() => {})
    return p
  }
  /** 全部書き終わるまで待つ */
  idle(): Promise<unknown> { return this.queue }

  private async put(name: string, make: (now: string | null) => string | null): Promise<Change> {
    for (let i = 0; i < 50; i++) {
      const before = await this.files.read(name)
      const after = make(before)
      if (after === null || after === before) return { name, before, after: before ?? '' }
      if (await this.files.write(name, after, before)) return { name, before, after }
      await new Promise((r) => setTimeout(r, 5 + i * 5))
    }
    throw new Error(`${name} に書けませんでした`)
  }

  /** 日を書き換える。無ければ作る */
  editDay(name: string, f: (e: Entry[]) => Entry[]): Promise<Change> {
    return this.turn(async () => {
      const c = await this.put(name, (now) => {
        const old = now === null ? stamp.parse(doc.newDay(name)) : stamp.parse(toLines(now))
        const next = f(old)
        if (next === old) return now
        const texts = stamp.texts(next)
        const head = doc.ensureHead(texts, name, name)
        return toText(stamp.join(head === texts ? next : stamp.update(next, head, dates.stampNow())))
      })
      if (c.after !== c.before) await this.link(name)
      return c
    })
  }
  /** 週から上を書き換える */
  editUpper(name: string, f: (lines: string[]) => string[]): Promise<Change> {
    return this.turn(async () => {
      const c = await this.put(name, (now) => {
        const old = now === null ? [''] : toLines(now)
        const next = f(old)
        return next === old ? now : toText(doc.ensureHead(next, name, now === null ? dates.now() : dates.today()))
      })
      if (c.after !== c.before) await this.link(name)
      return c
    })
  }
  /** 前に読んだ base を書き換えた text を入れる。その間に外で変わっていたら、両方を合わせる。
   * 両方が同じ番号を付けていたら、text のほうを変える（fixed = text はもう PC に届いているので、今のほうを変える） */
  save(name: string, base: string | null, text: string, fixed = false): Promise<Change> {
    return this.turn(async () => {
      const o = base ?? undefined
      const join = (a: string, b: string) => {
        const r = dates.kind(name) === 'day' ? renumber(o, a, b) : new Map()
        return mergeFile(name, o, a, r.size ? rewrite(name, o, b, new Map([[name, r]])) : b)
      }
      const c = await this.put(name, (now) => (now === null || now === base ? text : fixed ? join(text, now) : join(now, text)))
      if (c.after !== c.before) await this.link(name)
      return c
    })
  }
  /** 取り消す。その後に書かれたものは残す */
  undo(c: Change): Promise<Change> {
    return this.turn(() => this.put(c.name, (now) => (now === null || c.before === null ? now : now === c.after ? c.before : mergeFile(c.name, c.after, now, c.before))))
  }

  /** 週から上を開いた時、下にあるファイルの見出しが抜けていたら足す（ほかのアプリで作った日など） */
  async tidy(name: string): Promise<void> {
    const have = new Set(doc.sections(await this.lines(name) ?? []).map((s) => s.name))
    const kids = (await this.names()).filter((n) => dates.parent(n) === name && !have.has(n))
    if (kids.length) await this.turn(async () => { for (const k of kids) await this.link(k) })
  }

  /** name から上へ、親のファイルに name へのリンクがあるようにする */
  private async link(name: string): Promise<void> {
    for (let p = dates.parent(name); p; name = p, p = dates.parent(p)) {
      const child = name, up = p
      await this.put(up, (now) => {
        const old = now === null ? [''] : toLines(now)
        const next = doc.ensureHead(doc.addSection(old, child, dates.label(child)), up, now === null ? dates.now() : dates.today())
        return next === old ? now : toText(next)
      })
    }
  }
}
