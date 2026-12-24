// Neovim 版（Lua）の %s は半角の空白だけ。JavaScript の \s は全角の空白も含むので、ここの物を使う
export const S = '[ \\t\\n\\v\\f\\r]'
export const filled = (l: string | undefined): boolean => l !== undefined && /[^ \t\n\v\f\r]/.test(l)

/** ファイルの中身 → 行 */
export function toLines(text: string): string[] {
  return text.replace(/\n$/, '').split('\n')
}
export function toText(lines: string[]): string {
  return lines.join('\n') + '\n'
}
export function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((l, i) => l === b[i])
}
