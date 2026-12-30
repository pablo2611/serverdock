import { get, socket, type LogEntry, type Service } from '../api'
import { $, html, put } from '../dom'
import { clock, date } from '../format'
import { icon } from '../icons'
import { t } from '../prefs'
import { empty, type Cleanup } from '../ui'
import { servicesSetup } from './services'

const KEEP = 2000
const SEVERITY = { error: 0, warning: 1, info: 2, debug: 3 }

export function logs(root: HTMLElement, selected: string): Cleanup {
  let ws: WebSocket | undefined, retry = 0, stopped = false
  void start()

  async function start() {
    let list: Service[]
    try {
      const data = await get<{ available: boolean; services: Service[] }>('/services')
      if (!data.available) return put(root, empty(t('Este equipo no usa systemd', 'This machine does not use systemd'), t('Los registros se leen de journald, disponible en Linux con systemd.', 'Logs are read from journald, available on Linux with systemd.')))
      list = data.services
    } catch (error) { return put(root, empty(t('No se han podido cargar los registros', 'Could not load logs'), (error as Error).message)) }
    if (stopped) return
    if (!list.length) return put(root, empty(t('Elige qué servicios seguir', 'Choose which services to follow'), servicesSetup()))
    const name = list.find(s => s.name === selected)?.name ?? list[0].name

    put(root, html`<div class="toolbar">
        <label class="inline">${t('Servicio', 'Service')}<select id="service">${list.map(s => html`<option ${s.name === name && 'selected'}>${s.name}</option>`)}</select></label>
        <label class="inline">${t('Mostrar', 'Show')}<select id="level"><option value="3">${t('Todo', 'Everything')}</option><option value="1">${t('Avisos y errores', 'Warnings and errors')}</option><option value="0">${t('Solo errores', 'Errors only')}</option></select></label>
        <input id="search" type="search" placeholder="${t('Buscar en los registros', 'Search logs')}" aria-label="${t('Buscar en los registros', 'Search logs')}">
        <span class="live" role="status"></span>
        <button class="button quiet" id="save">${icon('download')}${t('Guardar', 'Save')}</button></div>
      <div class="log-frame"><div class="log" tabindex="0" role="log" aria-live="off" aria-label="${t('Registros de', 'Logs for')} ${name}"></div><button class="button" id="latest" hidden>${icon('down')}${t('Ir a lo último', 'Jump to latest')}</button></div>`)
    const view = $('.log', root), latest = $('#latest', root), live = $('.live', root)
    const level = $<HTMLSelectElement>('#level', root), search = $<HTMLInputElement>('#search', root)
    let entries: LogEntry[] = [], pending: LogEntry[] = [], frame = 0, follow = true

    const matches = (e: LogEntry) => SEVERITY[e.level] <= Number(level.value) && e.message.toLowerCase().includes(search.value.toLowerCase())
    const row = (e: LogEntry) => html`<div class="${e.level}"><time title="${date(e.time)}">${clock(e.time)}</time><span>${e.message}</span></div>`
    const settle = () => { if (follow) view.scrollTop = view.scrollHeight; latest.hidden = follow }
    const redraw = () => {
      const shown = entries.filter(matches)
      put(view, shown.length ? html`${shown.map(row)}` : html`<p class="muted">${entries.length ? t('Nada coincide con el filtro.', 'Nothing matches the filter.') : t('Todavía no hay registros.', 'No logs yet.')}</p>`)
      settle()
    }
    const flush = () => {
      frame = 0
      const fresh = pending.filter(matches)
      const first = !view.querySelector('div')
      entries = [...entries, ...pending].slice(-KEEP)
      pending = []
      if (first) return redraw()
      view.insertAdjacentHTML('beforeend', html`${fresh.map(row)}`.value)
      while (view.childElementCount > KEEP) view.firstElementChild!.remove()
      settle()
    }
    view.onscroll = () => { follow = view.scrollHeight - view.scrollTop - view.clientHeight < 30; latest.hidden = follow }
    latest.onclick = () => { follow = true; settle() }
    level.onchange = search.oninput = redraw
    $<HTMLSelectElement>('#service', root).onchange = e => { location.hash = `logs/${(e.target as HTMLSelectElement).value}` }
    $('#save', root).onclick = () => {
      const text = entries.filter(matches).map(e => `${new Date(e.time * 1000).toISOString()} ${e.level.toUpperCase()} ${e.message}`).join('\n')
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([text + '\n'], { type: 'text/plain' }))
      link.download = `${name}.log`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    }

    const state = (on: boolean) => { live.className = `live ${on ? 'on' : ''}`; live.textContent = on ? t('En directo', 'Live') : t('Reconectando…', 'Reconnecting…') }
    const connect = () => {
      const current = ws = socket(`/logs/${name}`)
      // Each connection replays recent history, so start clean.
      current.onopen = () => { entries = []; pending = []; redraw(); state(true) }
      current.onmessage = e => { pending.push(JSON.parse(e.data)); frame ||= requestAnimationFrame(flush) }
      current.onclose = e => { if (stopped) return; state(false); if (e.code !== 4401) retry = setTimeout(connect, 3000); else void get('/activity?limit=1').catch(() => {}) }
    }
    connect()
  }
  return () => { stopped = true; clearTimeout(retry); ws?.close() }
}
