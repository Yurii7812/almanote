-- 同じ操作を Neovim 版でした結果を返す。nvim -l parity.lua 入力.json 出力.json（almanote.nvim の中で動かす）
package.path = 'lua/?.lua;lua/?/init.lua;' .. package.path
local doc, stamp = require('almanote.doc'), require('almanote.stamp')
local f = assert(io.open(_G.arg[1])) local cases = vim.json.decode(f:read('*a')) f:close()
local function on(lines, fn)
  local b = vim.api.nvim_create_buf(false, true)
  vim.api.nvim_buf_set_lines(b, 0, -1, false, lines)
  fn(b)
  local l = vim.api.nvim_buf_get_lines(b, 0, -1, false)
  vim.api.nvim_buf_delete(b, { force = true })
  return l
end
local out = {}
for i, c in ipairs(cases) do
  local e = stamp.parse(c.raw)
  local marked = on(c.lines, function(b) doc.ensure_marks(b, c.size) end)
  local hunks = vim.text.diff(table.concat(stamp.texts(e), '\n') .. '\n', table.concat(c.lines, '\n') .. '\n', { result_type = 'indices' })
  out[i] = {
    hunks = hunks, marked = marked,
    clean = on(marked, doc.clean),
    head = on(c.lines, function(b) doc.ensure_head(b, c.name, 'x') end),
    saved = stamp.join(stamp.update(e, c.lines, '2099-01-01T00:00:00')),
    wrap = require('almanote.wrap').wrap(c.talk),
    section = on(c.week, function(b) doc.add_section(b, c.name, 'L') end),
  }
end
local w = assert(io.open(_G.arg[2], 'w')) w:write(vim.json.encode(out)) w:close()
