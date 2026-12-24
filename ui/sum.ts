// まとめる。下を読みながら、上を書く
import * as dates from '../core/dates.ts'
import * as doc from '../core/doc.ts'
import * as stamp from '../core/stamp.ts'
import { filled, toLines, toText } from '../core/text.ts'
import type { App, Place, View } from './app.ts'
import { bullets, fromBody, toBody, type Bullets, type Line, type Heads } from './bullets.ts'
import { grow } from './composer.ts'
import { fill, h, icon } from './dom.ts'
import { choice, iconButton, LAYERS, layers, near } from './head.ts'
import { popup } from './day.ts'
import { name as shown, t } from './lang.ts'
import { body, bullet, inline } from './render.ts'

/** スマホで、キーボードが出ていない時の画面の高さ（幅ごと） */
const tall = new Map<number, number>()
const seeTall = () => tall.set(innerWidth, Math.max(innerHeight, tall.get(innerWidth) ?? 0))
seeTall()
addEventListener('resize', seeTall)

/** 読むもの1つ。日ならブロック、上の層なら下のファイル */
interface Part { key: string; label: string; make(): Promise<HTMLElement[]> }

export async function sumView(app: App, p: Extract<Place, { v: 'sum' }>): Promise<View> {
  const { name } = p, day = dates.kind(name) === 'day'
  const side = !app.phone && app.settings.sum === 'side'
  if (!day) await app.store.tidy(name)
  // file はファイルの行。lines は、見えている範囲ごとの目印も付けた形。その目印がファイルに入るのは、目次を書いた時だけ
  let file = (await app.store.lines(name)) ?? []
  /** これから付ける目印の所（doc.journalRows の何番目か） */
  let tiles: number[] = []
  let lines = file

  const parts = (): Part[] => day
    ? doc.blocks(lines).map((b) => ({ key: String(b.id), label: t('ブロック{0}', b.id), make: async () => body(lines.slice(b.from, b.to), app.links, b.from) }))
    : doc.sections(lines).map((s) => ({ key: s.name, label: shown(s.name).main, make: () => source(s.name) }))
  const source = async (n: string): Promise<HTMLElement[]> => {
    const l = (await app.store.lines(n)) ?? []
    if (dates.kind(n) === 'day') {
      const d = doc.parse(l)
      const toc = d.items.map((x) => bullet(x.ind.length / 2, ...inline(x.text, app.links)))
      const text = d.journal === undefined ? [] : body(l.slice(d.journal + 1), app.links)
      return [...toc, ...(toc.length && text.length ? [h('hr')] : []), ...text]
    }
    return doc.sections(l).flatMap((s) => [h('h3', null, shown(s.name).main), ...body(doc.sectionBody(l, s.name), app.links)])
  }
  let list = parts()
  let at = 0
  /** 開いた時の場所 */
  const start = async () => {
   if (day) {
    // 直前に書いた文のあるブロックから。時刻の無い日は、最後のブロック
    const wrote = stamp.latest(await app.store.entries(name) ?? [])
    at = Math.max(0, wrote < 0 ? list.length - 1 : doc.blocks(lines).findLastIndex((b) => b.from <= wrote))
  } else {
    // 今来た所から。無ければ、まだ書いていない最初の所から
    at = list.findIndex((x) => x.key === p.child)
    if (at < 0) at = list.findIndex((x) => !doc.sectionBody(lines, x.key).length)
    if (at < 0) at = 0
   }
   const s = p.spot as { key: string } | undefined, k = s ? list.findIndex((x) => x.key === s.key) : -1
   if (k >= 0) at = k
  }
  const key = () => list[at]?.key ?? '1'
  const block = () => +key()

  // ---- 読むほう ----
  const read = h('div', { class: 'read', tabindex: -1 })
  const label = h('span'), count = h('span'), more = h('div', { class: 'more' })
  const back = h('button', { type: 'button', class: 'ic', 'aria-label': t('前へ'), title: t('前へ'), onclick: () => void step(-1) }, icon('back'))
  const next = h('button', { type: 'button', class: 'ic', 'aria-label': t('次へ'), title: t('次へ'), onclick: () => void step(1) }, icon('next'))
  /** 1画面ずつに分けた時の、それぞれの始まり */
  const pages = (): number[] => {
    const H = read.clientHeight, top = read.getBoundingClientRect().top - read.scrollTop, out = [0]
    if (read.scrollHeight <= H + 2) return out
    for (const k of read.children) {
      const r = k.getBoundingClientRect(), a = r.top - top, b = r.bottom - top
      if (b > out[out.length - 1] + H && a > out[out.length - 1] + 1) out.push(a - 4)
      while (b > out[out.length - 1] + H) out.push(out[out.length - 1] + H - 28) // 1画面より長い1行
    }
    return out
  }
  const max = () => read.scrollHeight - read.clientHeight
  const pageNow = (ps: number[]) => (read.scrollTop >= max() - 2 ? ps.length - 1 : Math.max(0, ps.filter((x) => x <= read.scrollTop + 4).length - 1))
  const status = () => {
    const ps = pages(), n = pageNow(ps)
    label.textContent = (list[at]?.label ?? '') + (day && list.length > 1 ? ` / ${list.length}` : '')
    count.textContent = day ? `${n + 1} / ${ps.length}` : `${at + 1} / ${list.length}`
    const end = read.getBoundingClientRect().bottom
    const left = [...read.children].filter((k) => !k.matches('.gap,hr') && k.getBoundingClientRect().bottom > end + 4).length
    more.textContent = left ? t('↓ あと{0}行', left) : ''
    back.disabled = at === 0 && read.scrollTop < 2
    next.disabled = at >= list.length - 1 && (n >= ps.length - 1)
  }
  read.addEventListener('scroll', status, { passive: true })
  const show = async (end = false) => {
    fill(read, list[at] ? await list[at].make() : h('p', { class: 'none' }, t('まだ書いていない')))
    read.scrollTop = 0
    if (end) read.scrollTop = pages().at(-1)!
    status()
  }
  const step = async (d: 1 | -1) => {
    const ps = pages(), n = pageNow(ps)
    if (d > 0 && n < ps.length - 1) { read.scrollTop = ps[n + 1]; status(); return }
    if (d < 0 && n > 0) { read.scrollTop = ps[n - 1]; status(); return }
    if (!list[at + d]) return
    await commit()
    at += d
    await show(d < 0)
    turn()
  }

  // ---- 見えている範囲が、そのまま1つのブロック ----
  /** 1画面の高さ。スマホでは、キーボードが出ていない時の高さで数える（出るたびに細切れにならないように） */
  const height = () => {
    if (side) return read.clientHeight
    const card = read.parentElement!, mine = write2.querySelector<HTMLElement>('.mine')
    const hidden = app.host.platform === 'android' ? (tall.get(innerWidth) ?? innerHeight) - innerHeight : 0
    return Math.max(120, card.clientHeight + (mine && !mine.hidden ? mine.offsetHeight + 12 : 0) + hidden - 16 - more.offsetHeight - 22)
  }
  const ghost = h('div', { class: 'read ghost', 'aria-hidden': true })
  /** もう付いている目印は動かさず、最後の目印より後ろを、1画面ずつに分ける */
  const tile = async (): Promise<void> => {
    if (!day) return
    const rows = doc.journalRows(file), last = doc.parse(file).marks.at(-1), first = rows.findIndex((i) => filled(file[i]) && (!last || i > last.at))
    tiles = []
    if (first >= 0) {
      if (!last) tiles.push(first)
      const from = rows[first]
      read.parentElement!.append(ghost)
      ghost.style.width = `${read.parentElement!.clientWidth - (side ? parseFloat(getComputedStyle(read.parentElement!).paddingLeft) * 2 : 0)}px`
      fill(ghost, body(file.slice(from), app.links, from))
      const wait = [...ghost.querySelectorAll('img')].filter((i) => !i.complete)
      for (const i of wait) i.loading = 'eager'
      if (wait.length) await Promise.race([Promise.all(wait.map((i) => new Promise((f) => { i.addEventListener('load', f); i.addEventListener('error', f) }))), new Promise((f) => setTimeout(f, 800))])
      const H = height(), kids = [...ghost.querySelectorAll<HTMLElement>(':scope > [data-i]')], y = (e: HTMLElement) => e.getBoundingClientRect()
      let top = kids[0] ? y(kids[0]).top : 0, now = from
      for (const k of kids) {
        const i = +k.dataset.i!
        if (i <= now || k.matches('.gap') || y(k).bottom - top <= H) continue
        const at = doc.place(file, i, now)
        if (at <= now) continue
        tiles.push(rows.indexOf(at))
        now = at
        top = y(kids.find((x) => +x.dataset.i! >= at) ?? k).top
      }
      ghost.remove()
    }
    lines = doc.markAt(file, tiles)
    list = parts()
  }
  /** ファイルが変わった後。文が同じなら分け方は変えない。変わっていれば分け直す */
  const took = (raw: string) => {
    const words = () => doc.journalRows(file).map((i) => file[i]).join('\n'), was = words()
    file = stamp.texts(stamp.parse(toLines(raw)))
    if (day) {
      const rows = doc.journalRows(file), last = doc.parse(file).marks.at(-1)
      if (last) tiles = tiles.filter((k) => rows[k] > last.at && k !== rows.findIndex((i) => i > last.at))
      if (words() !== was) { lines = doc.markAt(file, tiles); list = parts(); return void retile() }
    }
    lines = doc.markAt(file, tiles)
    list = parts()
  }
  const retile = async () => { const k = key(); await tile(); at = Math.max(0, list.findIndex((x) => x.key === k)); ed?.heads(); status() }

  // ---- 書くほう ----
  let raw = await app.store.read(name)
  const items = (): Line[] => {
    if (!day) return fromBody(doc.sectionBody(lines, key()))
    return doc.parse(lines).items.map((x) => ({ depth: x.ind.length / 2, text: x.text, id: x.id }))
  }
  const put = (l: string[], w: Line[]): string[] => day
    ? doc.setToc(l, w.filter((x) => !x.raw).map((x) => ({ id: x.id ?? block(), ind: doc.INDENT.repeat(x.depth), text: x.text })))
    : doc.setSection(l, key(), toBody(w))
  // 保存と読み直しは、1つずつ順番に（重なると、打ったばかりの字を消してしまう）
  let work: Promise<void> = Promise.resolve()
  const inLine = (f: () => Promise<void>): Promise<void> => { const p = work.then(f); work = p.catch(() => {}); return p }
  // 書く中身は、番が来てから取り出す（待っている間に、外の変更が入るかもしれない）
  const write = (w: () => Line[] | undefined) => inLine(async () => { const x = w(); if (x) await writeNow(x) })
  const writeNow = async (w: Line[]) => {
    if (raw === null) return
    const e = stamp.parse(toLines(raw))
    // 書いた所までの目印だけを付ける
    const upto = Math.max(0, ...clean(w).map((x) => x.id ?? block()))
    const text = toText(day ? stamp.join(stamp.update(e, put(doc.markAt(stamp.texts(e), tiles, upto), w), dates.stampNow())) : put(toLines(raw), w))
    if (text === raw) return
    const c = await app.store.save(name, raw, text)
    // 外の変更も一緒に入った時：書く欄に取り込む。その間にまた打っていたら、次に合わせる（raw は、書く欄のもとになった中身）
    const typed = ed !== undefined && !same(ed.get(), w)
    raw = typed ? text : c.after
    took(raw)
    if (ed && !typed && c.after !== text) ed.set(items())
  }
  const clean = (w: Line[]) => w.filter((x) => x.raw || filled(x.text))
  const same = (a: Line[], b: Line[]) => JSON.stringify(clean(a).map((x) => [x.raw ? 0 : x.depth, x.text, day ? x.id : 0])) === JSON.stringify(clean(b).map((x) => [x.raw ? 0 : x.depth, x.text, day ? x.id : 0]))

  let ed: Bullets | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let commit: () => Promise<void>, turn: () => void
  let write2: HTMLElement
  const none = () => {}
  let focus: () => void = none, repaint: () => void = none, begin: () => void = none
  const finish = async () => {
    await commit()
    if (day && p.moved) { app.drop('day', name); await app.go({ v: 'day', name }, { replace: true }) }
    else if (day) { if (!await app.back()) await app.today() } else await app.go({ v: 'upper', name, focus: key() }, { replace: true }).then(() => app.drop('upper', name))
  }
  const title = shown(name)
  const h1 = h('h1', null, side && title.sub ? `${title.main}（${title.sub}）` : title.main, h('small', null, ` ${t('をまとめる')}`))
  // 日・週・月・年・index：まとめる画面のまま、階層を移る
  const level = async (k: dates.Kind) => {
    let to: string = name, child: string | undefined
    const rank = (x: dates.Kind) => LAYERS.findIndex(([y]) => y === x)
    if (rank(k) > rank(dates.kind(name)!)) while (dates.kind(to) !== k) { child = to; to = dates.parent(to)! }
    else to = await near(app, key(), k)
    await app.jump(to, child, !child)
  }
  const ai = day && h('button', { type: 'button', class: 'btn', onclick: () => void app.go({ v: 'ai', name }) }, t('AIで作る'))
  const form = !app.phone && choice([{ v: 'side' as const, label: t('左右'), icon: 'side' as const }, { v: 'chat' as const, label: t('チャット'), icon: 'chat' as const }], app.settings.sum,
    async (v) => { await app.set({ sum: v }); await app.go({ v: 'sum', name, child: day ? undefined : key() }, { replace: true }) }, t('まとめる時'))

  if (side) {
    const right = h('section', { class: 'write', 'aria-label': day ? t('目次') : t('{0}の結論', title.main) })
    const save = async () => { clearTimeout(timer); await write(() => ed?.get()) }
    commit = async () => { if (ed) { ed.set(ed.get()); await save() } }
    const change = () => { clearTimeout(timer); timer = setTimeout(() => void save(), 500) }
    const keys = [
      { key: 'Tab', run: () => { void step(1); return true }, shift: () => { void step(-1); return true } },
      { key: 'Mod-q', run: () => { void finish(); return true } },
    ]
    // 見出しを押したら、そのブロックへ。箇条書きの上で動いただけ（負の番号）なら、カーソルはそのまま
    const heads: Heads = {
      all: () => list.map((x) => +x.key), label: (id) => t('ブロック{0}', id),
      pick: (n) => void (async () => {
        const i = list.findIndex((x) => +x.key === Math.abs(n))
        if (i < 0 || i === at) return ed?.focus()
        if (n > 0) await commit()
        // 打ったばかりの行は、まだ番号が無い。動く前に、今のブロックのものにする
        else { await Promise.resolve(); ed?.set(ed.get()) }
        at = i
        await show()
        if (n > 0) turn(); else ed?.heads()
      })(),
    }
    const build = () => {
      ed?.destroy()
      ed = bullets({ lines: items(), id: day ? block : undefined, heads: day ? heads : undefined, label: day ? t('目次') : t('{0}の結論', list[at]?.label ?? ''), change, keys })
      if (day) fill(right, h('h2', null, t('目次')), ed.el)
      else fill(right, h('h2', null, t('{0}の結論', title.main)), list.map((x, i) => {
        const b = doc.sectionBody(lines, x.key)
        if (i === at) return h('div', { class: 'part now' }, h('h3', { class: x.key === dates.today() ? 'today' : undefined }, dates.label(x.key)), ed!.el)
        if (!b.length) return null
        return h('div', { class: 'part', onclick: async () => { await commit(); at = i; await show(); turn() } }, h('h3', { class: x.key === dates.today() ? 'today' : undefined }, dates.label(x.key)), body(b, app.links))
      }))
    }
    build()
    turn = () => {
      if (day) ed!.goto(block())
      else {
        build()
        // もう書いてあれば、そのまとめの上に止まるだけ（足すなら Enter）
        const v = ed!.view
        v.dispatch({ selection: { anchor: v.state.doc.length } })
        right.querySelector('.now')?.scrollIntoView({ block: 'nearest' })
      }
      if (document.activeElement !== read) ed!.focus()
    }
    // 左を読んでいる時：Tab で次へ、Enter で右へ。端でもう一度回すと、右も一緒に次へ
    read.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') { e.preventDefault(); void step(e.shiftKey ? -1 : 1) }
      else if (e.key === 'Enter') { e.preventDefault(); ed!.focus() }
    })
    let wheel = 0, edge = false, moving = false
    read.addEventListener('wheel', (e) => {
      const d = e.deltaY > 0 ? 1 : -1, end = d > 0 ? read.scrollTop >= max() - 2 : read.scrollTop < 2
      // 1回の動きの途中で端に着いた時は、そこで止まる
      if (e.timeStamp - wheel > 200) edge = end
      wheel = e.timeStamp
      if (!edge || !end || moving || !e.deltaY || !list[at + d]) return
      edge = false
      moving = true
      void step(d).finally(() => { moving = false })
    }, { passive: true })
    focus = turn
    write2 = right
  } else {
    // スマホ：読む文章が上、自分の箇条書きが入力欄のすぐ上
    const mine = h('div', { class: 'mine' })
    const area = h('textarea', { rows: 1 })
    let depth = 0, fix = -1
    const dot = h('span', { class: 'dot d0', 'aria-hidden': true }, '•')
    const here = () => (day ? items().filter((x) => x.id === block()) : items())
    const paint = () => {
      const l = here()
      area.placeholder = day ? t('目次に書く') : t('{0}の結論を書く', dates.kind(key()) === 'day' ? t('{0}日', +key().slice(8)) : list[at]?.label ?? '')
      area.setAttribute('aria-label', area.placeholder)
      dot.className = `dot d${depth}`
      area.style.paddingLeft = `${1.75 + depth * 1}rem`
      dot.style.left = `${0.75 + depth * 1}rem`
      dot.hidden = depth === 0 && !area.value
      mine.hidden = !l.length
      fill(mine, l.map((x, i) => {
        const el = x.raw ? h('div', { class: 'ln' }, x.text) : bullet(x.depth, ...inline(x.text, app.links))
        if (i === fix) el.classList.add('fixing')
        if (!x.raw) el.addEventListener('click', () => { fix = i; depth = x.depth; area.value = x.text; paint(); grow(area); area.focus() })
        return el
      }))
      mine.scrollTop = mine.scrollHeight
    }
    const add = async () => {
      const text = area.value.trim().replace(/\s*\n\s*/g, ' '), id = block(), d = depth
      const old = fix >= 0 ? here()[fix] : undefined
      if (!text && !old) return
      fix = -1
      area.value = ''
      await write(() => {
        const all = items(), mine = (x: Line) => !day || x.id === id
        const k = old ? all.findIndex((x) => x.id === old.id && x.text === old.text && x.depth === old.depth) : -1
        if (k >= 0) { if (text) all[k] = { ...all[k], text, depth: d }; else all.splice(k, 1) } else if (text) {
          const last = all.findLastIndex(mine)
          all.splice(last >= 0 ? last + 1 : day ? all.filter((x) => (x.id ?? 0) < id).length : all.length, 0, { depth: d, text, id: day ? id : undefined })
        }
        return doc.fixIndent(all.map((x) => ({ ...x, ind: doc.INDENT.repeat(x.depth) }))).map((x) => (x.raw ? x : { ...x, depth: x.ind.length / 2 }))
      })
      paint()
      grow(area)
    }
    const limit = () => { const l = here().filter((x) => !x.raw); const k = fix >= 0 ? fix : l.length; const all = items().filter((x) => !x.raw && (!day || (x.id ?? 0) <= block())); const up = fix >= 0 ? l[k - 1] : l.at(-1) ?? all.at(-1); return up ? Math.min(up.depth + 1, doc.DEPTH - 1) : 0 }
    area.addEventListener('beforeinput', (e) => {
      if (area.selectionStart !== 0 || area.selectionEnd !== 0) return
      if (e.inputType === 'insertText' && (e.data === ' ' || e.data === '　')) { e.preventDefault(); depth = Math.min(depth + 1, limit()); paint() }
      else if (e.inputType === 'deleteContentBackward' && depth > 0) { e.preventDefault(); depth--; paint() }
    })
    area.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Backspace' && !area.value && depth > 0) { e.preventDefault(); depth--; paint() }
      else if (e.key === 'Enter') { e.preventDefault(); void add() }
      else if (e.key === 'Tab') { e.preventDefault(); void step(e.shiftKey ? -1 : 1) }
      else if (e.key === 'q' && e.ctrlKey) { e.preventDefault(); void finish() }
    })
    area.addEventListener('input', () => { app.remember('draft-sum', area.value ? `${name} ${key()} ${area.value}` : ''); dot.hidden = depth === 0 && !area.value; grow(area) })
    commit = async () => { if (filled(area.value)) await add(); app.remember('draft-sum', '') }
    turn = () => { fix = -1; depth = here().at(-1)?.depth ?? 0; paint() }
    begin = () => {
    const kept = app.state['draft-sum']
    if (kept?.startsWith(`${name} `)) { const [, k, ...x] = kept.split(' '); const i = list.findIndex((y) => y.key === k); if (i >= 0) { at = i; area.value = x.join(' ') } }
    depth = here().at(-1)?.depth ?? 0
    }
    write2 = h('div', { class: 'writebar' }, h('div', { class: 'status' }, label, count), mine,
      h('div', { class: 'bar' }, back, next, h('div', { class: 'field' }, dot, area), h('button', { type: 'button', class: 'send', 'aria-label': t('足す'), onclick: () => void add() }, icon('up'))))
    paint()
    repaint = paint
    focus = () => { paint(); grow(area); if (!app.phone) area.focus() }
    let x = 0, y = 0
    read.addEventListener('touchstart', (e) => { x = e.touches[0].clientX; y = e.touches[0].clientY }, { passive: true })
    read.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) void step(dx < 0 ? 1 : -1) })
  }

  const el = side
    ? h('div', { class: 'screen sum' },
      h('header', { class: 'top' }, layers(app, () => name, level), h1, h('span', { class: 'grow' }), form, iconButton('done', t('終わる'), () => void finish())),
      h('main', { class: 'two', style: { gridTemplateColumns: `${app.settings.left}fr 1px ${1 - app.settings.left}fr` } },
        h('section', { class: 'left', 'aria-label': t('もとの文') }, h('div', { class: 'status' }, label, count), read, more), split(app), write2),
      h('footer', { class: 'foot' }, h('div', { class: 'keys grow' }, [['Space', t('行の頭で一段下げる')], ['Backspace', t('一段戻す')], ['Tab', t('次へ')], ['Ctrl+Q', t('終わる')]].map(([k, l]) => h('span', null, h('kbd', null, k), ` ${l}`))), ai, back, next))
    : h('div', { class: 'screen sum chat' },
      h('header', { class: 'top' }, iconButton('back', t('終わる'), () => void finish()), app.phone
        ? h('button', { type: 'button', class: 'datebtn', title: t('ほかの階層へ'), onclick: (e: MouseEvent) => popup(e.clientX, e.clientY, LAYERS.filter(([k]) => k !== dates.kind(name)).map(([k, l]) => [k === 'index' ? l : t(l), () => void level(k)])) }, h1, icon('down', 14))
        : [layers(app, () => name, level), h1], h('span', { class: 'grow' }), form, ai),
      h('main', { class: 'card' }, read, more), write2)
  // 窓の大きさが変わったら、まだ使っていない分だけ分け直す（スマホはキーボードで高さが変わるので、幅が変わった時だけ）
  let wide = 0, high = 0, again: ReturnType<typeof setTimeout> | undefined
  const size = new ResizeObserver(() => {
    status()
    const w = read.clientWidth, H = side ? read.clientHeight : 0
    if (!wide || (w === wide && H === high)) return
    wide = w; high = H
    clearTimeout(again)
    again = setTimeout(() => void (async () => { await commit(); await retile(); await show() })(), 200)
  })
  return {
    el,
    refresh: () => inLine(async () => {
      const now = await app.store.read(name)
      if (now === raw || now === null) return
      if (ed && !same(ed.get(), items())) await writeNow(ed.get()) // 書きかけと合わせる
      else {
        const k = key()
        raw = now
        took(now)
        at = Math.max(0, list.findIndex((x) => x.key === k))
        if (ed) { if (!same(ed.get(), items())) ed.set(items()) } else repaint()
      }
      status()
    }),
    flush: () => commit(),
    spot: () => ({ key: key(), top: read.scrollTop }),
    child: () => (day ? undefined : list[at]?.key),
    close: () => { size.disconnect(); clearTimeout(again); clearTimeout(timer); ed?.destroy() },
    shown() {
      void (async () => {
        await tile()
        await start()
        begin()
        wide = read.clientWidth; high = side ? read.clientHeight : 0
        size.observe(read)
        focus()
        await show()
        const s = p.spot as { key: string; top: number } | undefined
        if (s?.key === key()) read.scrollTop = s.top
      })()
    },
    key(e) { if (e.key === 'q' && (e.ctrlKey || e.metaKey)) { void finish(); return true } return false },
  }
}
/** 左右の幅を変える */
function split(app: App): HTMLElement {
  const el = h('div', { class: 'split', role: 'separator', 'aria-orientation': 'vertical' })
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    const box = el.parentElement!.getBoundingClientRect()
    let left = app.settings.left
    const move = (m: PointerEvent) => { left = Math.max(0.25, Math.min(0.75, (m.clientX - box.left) / box.width)); el.parentElement!.style.gridTemplateColumns = `${left}fr 1px ${1 - left}fr` }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', () => { el.removeEventListener('pointermove', move); void app.set({ left }) }, { once: true })
  })
  return el
}
