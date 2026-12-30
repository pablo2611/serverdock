// html`` escapes every interpolated value, so file names, log lines and
// process names from the server can never become markup.
export class Html {
  readonly value: string
  constructor(value: string) { this.value = value }
  toString() { return this.value }
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const render = (value: unknown): string =>
  value instanceof Html ? value.value
    : Array.isArray(value) ? value.map(render).join('')
      : value === null || value === undefined || value === false ? ''
        : String(value).replace(/[&<>"']/g, c => ENTITIES[c])

export const html = (parts: TemplateStringsArray, ...values: unknown[]) =>
  new Html(parts.reduce((out, part, i) => out + render(values[i - 1]) + part))

export const put = (element: Element, content: Html) => { element.innerHTML = content.value }
export const $ = <T extends HTMLElement = HTMLElement>(selector: string, from: ParentNode = document) =>
  from.querySelector<T>(selector)!
export const $$ = <T extends HTMLElement = HTMLElement>(selector: string, from: ParentNode = document) =>
  [...from.querySelectorAll<T>(selector)]
