// 段階2の終わりの条件：Neovim 版と同時に同じ日を開き、両方で書いて、どちらの言葉も残る
import { expect, test } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { day, plain, read, start, today } from './helper.ts'

const { NVIM, ALMANOTE_NVIM } = process.env
// 途中で失敗しても、起動した nvim を残さない
const running = new Set<ReturnType<typeof spawn>>()
test.afterEach(() => { for (const p of running) p.kill(); running.clear() })
test.skip(!NVIM || !ALMANOTE_NVIM)
for (const write of ['chat', 'page']) test(`Neovim 版と同時に書く（${write}）`, async () => {
  const r = await start({ size: [1280, 800], settings: { write }, seed: (v) => day(v, today, '初めから') })
  const sock = join(r.home, 'nv.sock')
  const env = { PATH: process.env.PATH!, HOME: r.home, XDG_CONFIG_HOME: join(r.home, '.config'), XDG_DATA_HOME: join(r.home, 'd'), XDG_STATE_HOME: join(r.home, 's'), XDG_CACHE_HOME: join(r.home, 'c'), XDG_RUNTIME_DIR: r.home, NVIM_APPNAME: 'almanote', ALMANOTE_DIR: r.vault, TZ: 'Asia/Tokyo', TERM: 'xterm' }
  const nv = spawn(NVIM!, ['--headless', '--listen', sock, '-u', join(ALMANOTE_NVIM!, 'init.lua'), '--cmd', `set rtp^=${ALMANOTE_NVIM}`], { env, stdio: 'pipe' })
  running.add(nv)
  let log = ''
  nv.stderr.on('data', (d) => { log += d })
  const ex = (e: string) => execFileSync(NVIM!, ['--server', sock, '--remote-expr', e], { env, encoding: 'utf8', timeout: 8000 })
  await expect.poll(() => { try { return ex('bufname("%")') } catch { return '' } }, { timeout: 15000 }).toContain(today)
  const box = write === 'chat' ? r.page.getByRole('textbox', { name: '今日に書く' }) : undefined
  for (let i = 0; i < 12; i++) {
    ex(`luaeval("(function() vim.api.nvim_buf_set_lines(0, -1, -1, false, {'', 'ネオ${i}'}) vim.cmd('silent! write') return 1 end)()")`)
    if (box) { await box.fill(`画面${i}`); await box.press('Enter') } else { await r.page.keyboard.press('Control+End'); await r.page.keyboard.type(`\n\n画面${i}`) }
    await r.page.waitForTimeout(i % 2 ? 50 : 700)
  }
  await r.page.waitForTimeout(1500)
  ex(`luaeval("(function() vim.cmd('silent! write') return 1 end)()")`)
  await r.page.waitForTimeout(1200)
  const t = plain(read(r, today))
  for (let i = 0; i < 12; i++) { expect(t, log).toContain(`ネオ${i}`); expect(t, log).toContain(`画面${i}`) }
  expect(ex('join(getline(1, "$"), "|")')).toContain('画面11')
  expect(r.errors).toEqual([])
  await r.app.close()
})
