import { $, html, put, type Html } from './dom'
import { icon } from './icons'
import { t } from './prefs'

export type Cleanup = () => void

export function toast(message: string, kind: 'ok' | 'bad' = 'ok') {
  let host = document.querySelector('.toasts')
  if (!host) {
    host = document.createElement('div')
    host.className = 'toasts'
    host.setAttribute('role', 'status')
    document.body.append(host)
  }
  const item = document.createElement('div')
  item.className = `toast ${kind}`
  put(item, html`${icon(kind)}<span>${message}</span>`)
  host.append(item)
  setTimeout(() => item.remove(), kind === 'bad' ? 8000 : 3500)
}
export const fail = (error: unknown) => toast(error instanceof Error ? error.message : String(error), 'bad')

interface Ask { title: string; body?: Html; field?: { label: string; value?: string }; action: string; danger?: boolean }

/** Resolves to the field's text (or '' without a field), or null when dismissed. */
export function ask({ title, body, field, action, danger }: Ask): Promise<string | null> {
  const dialog = document.createElement('dialog')
  put(dialog, html`<form method="dialog">
    <h2>${title}</h2>${body}
    ${field && html`<label>${field.label}<input name="value" value="${field.value}" required autocomplete="off" spellcheck="false"></label>`}
    <div class="row end"><button type="button" class="button quiet" data-cancel>${t('Cancelar', 'Cancel')}</button>
    <button class="button ${danger ? 'danger' : ''}" value="ok">${action}</button></div></form>`)
  document.body.append(dialog)
  $('[data-cancel]', dialog).onclick = () => dialog.close('')
  dialog.showModal()
  const input = dialog.querySelector('input')
  if (input) {
    const dot = input.value.lastIndexOf('.')
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length)
  } else $('[data-cancel]', dialog).focus()
  return new Promise(resolve => dialog.addEventListener('close', () => {
    dialog.remove()
    resolve(dialog.returnValue === 'ok' ? input?.value ?? '' : null)
  }))
}

/** Runs now and then again `ms` after each run finishes. Skips work while the tab is hidden. */
export function every(ms: number, work: () => Promise<void>): Cleanup {
  let timer = 0, stopped = false
  const run = async () => {
    if (!document.hidden) await work()
    if (!stopped) timer = setTimeout(run, ms)
  }
  void run()
  return () => { stopped = true; clearTimeout(timer) }
}

export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast(t('Copiado', 'Copied')) } catch { toast(t('El navegador no ha permitido copiar.', 'The browser did not allow copying.'), 'bad') }
}

export const empty = (title: string, copy: Html | string) => html`<div class="empty"><h2>${title}</h2><p>${copy}</p></div>`
