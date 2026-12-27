export const ns = 'http://www.w3.org/2000/svg';
export const ink = '#253247';
type Attributes = Record<string, string | number>;

export function append<K extends keyof SVGElementTagNameMap>(
  parent: SVGElement,
  tag: K,
  attrs: Attributes,
  text?: string
) {
  const el = document.createElementNS(ns, tag);
  for (const [key, val] of Object.entries(attrs))
    el.setAttribute(key, String(val));
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}
