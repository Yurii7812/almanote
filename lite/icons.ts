// 線のアイコン。画面版（ui/dom.ts）と同じ描き方
import { icon } from '../ui/dom.ts'

const MORE = {
  plus: '<path d="M10 3.5v13M3.5 10h13"/>',
  send: '<path d="M10 16V4M5 9l5-5 5 5"/>',
  camera: '<path d="M3 6.5h3l1.5-2.5h5L14 6.500h3v10H3z"/><circle cx="10" cy="11" r="3.2"/>',
  link: '<path d="M8.5 11.5l3-3M7 9l-2.3 2.3a2.8 2.8 0 0 0 4 4L11 13M9 7l2.3-2.3a2.8 2.8 0 0 1 4 4L13 11"/>',
  note: '<path d="M5 2.5h7l3.5 3.5v11.5H5z"/><path d="M12 2.5V6h3.5M10.2 9v6M7.2 12h6"/>',
  list: '<path d="M7 5h10M7 10h10M7 15h10"/><path d="M3 5h.5M3 10h.5M3 15h.5" stroke-width="2.4"/>',
  tocadd: '<path d="M3 5h9M3 10h6M3 15h6M14.500 10v7M11 13.5h7"/>',
  tochead: '<path d="M3 5h14M3 10h6M3 15h6M11.5 13.500l2.5 2.5 4-5"/>',
  eye: '<path d="M2 10s3-5.500 8-5.5 8 5.5 8 5.5-3 5.5-8 5.5S2 10 2 10z"/><circle cx="10" cy="10" r="2.5"/>',
  text: '<path d="M3.500 5h13M3.5 8.5h13M3.5 12h13M3.5 15.500h8"/>',
}
export type Name = keyof typeof MORE | Parameters<typeof icon>[0]
export function svg(name: Name, size = 22): SVGSVGElement {
  if (!(name in MORE)) return icon(name as Parameters<typeof icon>[0], size)
  const t = document.createElement('template')
  t.innerHTML = `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${MORE[name as keyof typeof MORE]}</svg>`
  return t.content.firstChild as SVGSVGElement
}
