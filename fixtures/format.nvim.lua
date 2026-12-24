-- nvim -l test/format.lua
-- docs/FORMAT.md の見本（test/vault）が、読んで書いても1文字も変わらないか。GUI・Android 版も同じ見本で確かめる
-- 見本を作り直す時: nvim -l test/format.lua write
package.path = 'lua/?.lua;lua/?/init.lua;' .. package.path
vim.opt.runtimepath:append('.')
local dates, doc, stamp, tree = require('almanote.dates'), require('almanote.doc'), require('almanote.stamp'), require('almanote.tree')
local V, write = 'test/vault', _G.arg[1] == 'write'
local function text(l) return table.concat(l, '\n') .. '\n' end
local function bytes(p) local f = assert(io.open(p, 'rb')) local s = f:read('*a') f:close() return s end
local function put(p, s) local f = assert(io.open(p, 'wb')) f:write(s) f:close() end

--- 開いて保存した時と同じことをする
local function again(dir, name)
  local e = tree.entries(dir .. '/' .. name .. '.md')
  local b = vim.api.nvim_create_buf(false, true)
  vim.api.nvim_buf_set_lines(b, 0, -1, false, stamp.texts(e))
  doc.ensure_head(b, name, 'x')
  if dates.kind(name) == 'day' then
    doc.ensure_marks(b, 30)
    doc.clean(b)
    return text(stamp.join(stamp.update(e, vim.api.nvim_buf_get_lines(b, 0, -1, false), '2099-01-01T00:00:00')))
  end
  return text(vim.api.nvim_buf_get_lines(b, 0, -1, false))
end

-- 週の例。月の境目が全部入るように、4年分の月初と月末と日曜
local weeks = {}
for i = 0, 1460 do
  local t = os.date('*t', os.time({ year = 2024, month = 1, day = 1 + i, hour = 12 }))
  local last = os.date('*t', os.time({ year = t.year, month = t.month, day = t.day + 1, hour = 12 })).day == 1
  if t.day == 1 or last or t.wday == 1 then
    local d = ('%d-%02d-%02d'):format(t.year, t.month, t.day)
    weeks[#weeks + 1] = d .. '\t' .. dates.parent(d) .. '\t' .. dates.label(dates.parent(d))
  end
end
if write then put('test/weeks.txt', text(weeks)) end
assert(bytes('test/weeks.txt') == text(weeks), 'weeks.txt と違う')

local names = {}
for f in vim.fs.dir(V) do names[#names + 1] = f:match('^(.*)%.md$') end
assert(#names >= 6)
for _, n in ipairs(names) do
  if dates.kind(n) then
    if write then put(V .. '/' .. n .. '.md', again(V, n)) end
    local want, got = bytes(V .. '/' .. n .. '.md'), again(V, n)
    assert(want == got, n .. ' が変わる\n' .. vim.text.diff(want, got))
  end
end
-- 日から上へたどっても、もうある見出しは増えも減りもしない
local tmp = vim.fn.tempname()
vim.fn.mkdir(tmp, 'p')
for _, n in ipairs(names) do vim.uv.fs_copyfile(V .. '/' .. n .. '.md', tmp .. '/' .. n .. '.md') end
for _, n in ipairs(names) do if dates.kind(n) == 'day' then tree.link(tmp, n) end end
for f in vim.fs.dir(tmp) do assert(bytes(tmp .. '/' .. f) == bytes(V .. '/' .. f), f .. ' が変わる') end
vim.fn.delete(tmp, 'rf')
print('ファイルの形: ok')
