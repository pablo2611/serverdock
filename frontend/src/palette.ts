// Command palette: Ctrl+K or Cmd+K.
import { $, $$, html, put } from './dom'
import { icon, type Icon } from './icons'
import { t } from './prefs'

export interface Command { icon: Icon; label: string; hint?: string; run: () => void }

const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

export async function openPalette(base: Command[], more: Promise<Command[]>) {
  if (document.querySelector('dialog[open]')) return
  let commands = base, shown: Command[] = [], active = 0
  const dialog = document.createElement('dialog')
  dialog.className = 'palette'
  put(dialog, html`<div class="ask">${icon('search')}<input type="text" role="combobox" aria-expanded="true" aria-controls="commands" autocomplete="off" spellcheck="false" placeholder="${t('Ir a… o ejecutar una acción', 'Go to… or run an action')}" aria-label="${t('Buscar acciones', 'Search actions')}"></div><ul id="commands" role="listbox"></ul>`)
  document.body.append(dialog)
  const input = $<HTMLInputElement>('input', dialog), list = $('ul', dialog)
  const run = (command?: Command) => { if (command) { dialog.close(); command.run() } }
  const draw = () => {
    const words = plain(input.value).split(/\s+/)
    shown = commands.filter(c => words.every(w => plain(`${c.label} ${c.hint ?? ''}`).includes(w)))
    active = Math.max(0, Math.min(active, shown.length - 1))
    put(list, shown.length ? html`${shown.map((c, i) => html`<li role="option" id="command-${i}" aria-selected="${i === active}">${icon(c.icon)}<span>${c.label}</span><small>${c.hint}</small></li>`)}` : html`<li class="none">${t('Ninguna acción coincide.', 'No matching action.')}</li>`)
    input.setAttribute('aria-activedescendant', shown.length ? `command-${active}` : '')
    $$('[role=option]', list).forEach((li, i) => {
      li.onclick = () => run(shown[i])
      li.onpointermove = () => { if (active !== i) { active = i; draw() } }
    })
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }
  input.oninput = () => { active = 0; draw() }
  input.onkeydown = event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step && shown.length) { event.preventDefault(); active = (active + step + shown.length) % shown.length; draw() }
    if (event.key === 'Enter') { event.preventDefault(); run(shown[active]) }
  }
  dialog.onclick = event => { if (event.target === dialog) dialog.close() }
  dialog.onclose = () => dialog.remove()
  draw()
  dialog.showModal()
  commands = [...base, ...await more.catch(() => [])]
  if (dialog.isConnected) draw()
}
