// チャットの背景の模様（自分で描いた小さい線画）を、1枚の繰り返せる SVG にする：node tools/wall.mjs
import { writeFileSync } from 'node:fs'
const D = [
  'M4 17a14 14 0 0 1 28 0zM18 3v-2M18 17v13a4 4 0 0 1-8 0M11 17q3-9 7-14M25 17q-3-9-7-14', // 傘
  'M18 11c-5-5-13-1-12 8 1 8 6 13 12 10 6 3 11-2 12-10 1-9-7-13-12-8zM18 11c0-4 1-7 4-9M19 6c3 1 6 0 7-3-3-1-6 0-7 3z', // りんご
  'M6 30l2-8L25 5l6 6-17 17zM22 8l6 6M8 22l6 6', // えんぴつ
  'M6 10h20v12a7 7 0 0 1-7 7h-6a7 7 0 0 1-7-7zM26 13h3a4 4 0 0 1 0 9h-3M12 6q-2-2 0-4M19 6q-2-2 0-4', // カップ
  'M18 8C14 5 9 4 3 5v22c6-1 11 0 15 3 4-3 9-4 15-3V5c-6-1-11 0-15 3zM18 8v22M8 11q4 0 6 2M8 17q4 0 6 2M28 11q-4 0-6 2', // 本
  'M6 30C4 14 14 5 31 5c0 17-9 26-23 23M4 33L22 14M14 22v-7M18 18h7', // 葉
  'M25 24A13 13 0 1 1 15 4a10 10 0 0 0 10 20zM28 7v5M25.500 9.500h5', // 月
  'M18 4l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z', // 星
  'M10 26a7 7 0 0 1 0-14 9 9 0 0 1 17-1 7.500 7.500 0 0 1 0 15z', // 雲
  'M4 8h28v20H4zM4 9l14 11L32 9', // 手紙
  'M18 31C5 22 3 16 4 11c2-7 11-7 14 0 3-7 12-7 14 0 1 5-1 11-14 20z', // ハート
  'M18 14a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM18 14c-4-6-1-11 0-11s4 5 0 11M22 18c6-4 11-1 11 0s-5 4-11 0M18 22c4 6 1 11 0 11s-4-5 0-11M14 18c-6 4-11 1-11 0s5-4 11 0', // 花
  'M4 20c4-9 15-12 23-3l6-5v14l-6-5C19 30 8 28 4 20zM11 17h.500', // 魚
  'M18 4v20a5 5 0 1 1-3-4.500M18 4l12-2v18a5 5 0 1 1-3-4.500M18 10l12-2', // 音符
  'M5 12h5l3-5h10l3 5h5v17H5zM18 14a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', // カメラ
  'M18 4a14 14 0 1 0 0 28 14 14 0 0 0 0-28zM18 10v9l6 3', // 時計
  'M4 16L18 4l14 12M8 14v17h20V14M15 31v-9h6v9', // 家
  'M8 30l3-15h14l3 15zM18 15V9M12 9q6-9 12 0-6 5-12 0z', // 芽の鉢
]
const S = 420, N = 7, C = S / N
let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const items = []
let last = []
for (let y = 0; y < N; y++) {
  const row = []
  for (let x = 0; x < N; x++) {
    let k
    do k = Math.floor(rnd() * D.length); while (row.slice(-3).includes(k) || last.slice(Math.max(0, x - 1), x + 2).includes(k))
    row.push(k)
    const cx = x * C + (y % 2 ? C / 2 : 0) + C / 2 + (rnd() - .5) * 10, cy = y * C + C / 2 + (rnd() - .5) * 10, r = Math.round((rnd() - .5) * 60), z = (.92 + rnd() * .22).toFixed(2)
    // 端にかかるものは、反対側にも描いて継ぎ目を無くす
    for (const dx of [0, -S]) if (cx + dx > -30 && cx + dx < S + 30) for (const dy of [0, S, -S]) if (cy + dy > -30 && cy + dy < S + 30) items.push(`<path transform="translate(${(cx + dx).toFixed(1)} ${(cy + dy).toFixed(1)}) rotate(${r}) scale(${z}) translate(-18 -18)" d="${D[k].replaceAll('.500', '.5')}"/>`)
  }
  last = row
}
writeFileSync('ui/wall.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}"><g fill="none" stroke="#000" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${items.join('')}</g></svg>\n`)
