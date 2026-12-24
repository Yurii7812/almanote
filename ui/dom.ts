type Child = Node | string | undefined | null | false | Child[]
type Props = Record<string, unknown>
/** 要素を作る。on… は出来事、class は文字、ほかは属性 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === false || v === null) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'style') Object.assign(el.style, v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  add(el, kids)
  return el
}
function add(el: Node, kids: Child[]): void {
  for (const c of kids) {
    if (Array.isArray(c)) add(el, c)
    else if (c || c === '') el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c)
  }
}
export function fill(el: Element, ...kids: Child[]): void { el.replaceChildren(); add(el, kids) }

const ICONS = {
  search: '<circle cx="9" cy="9" r="6"/><path d="M13.5 13.5L18 18"/>',
  settings: '<path d="M3 6h14M3 14h14"/><circle cx="7" cy="6" r="2" class="hole"/><circle cx="13" cy="14" r="2" class="hole"/>',
  back: '<path d="M12 4l-6 6 6 6"/>',
  next: '<path d="M8 4l6 6-6 6"/>',
  down: '<path d="M5 8l5 5 5-5"/>',
  up: '<path d="M10 16V4M5 9l5-5 5 5"/>',
  close: '<path d="M5 5l10 10M15 5L5 15"/>',
  reply: '<path d="M8 5L4 9l4 4M4 9h8a4 4 0 0 1 4 4v2"/>',
  rule: '<path d="M3 10h14"/>',
  clip: '<path d="M16 9.5l-6.2 6.2a3.6 3.6 0 0 1-5.1-5.1l6.6-6.6a2.4 2.4 0 0 1 3.4 3.4l-6.5 6.5a1.2 1.2 0 0 1-1.7-1.7L12 6.8"/>',
}
export function icon(name: keyof typeof ICONS, size = 20): SVGSVGElement {
  const t = document.createElement('template')
  t.innerHTML = `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${ICONS[name]}</svg>`
  return t.content.firstChild as SVGSVGElement
}
