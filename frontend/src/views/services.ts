import { api, get, type Service } from '../api'
import { $$, html, put } from '../dom'
import { bytes, duration } from '../format'
import { icon } from '../icons'
import { t } from '../prefs'
import { ask, empty, every, fail, toast, type Cleanup } from '../ui'

export function badge(s: Service) {
  const [kind, label] = !s.installed ? ['off', t('No instalado', 'Not installed')]
    : s.state === 'active' ? ['ok', t('Activo', 'Running')]
      : s.state === 'failed' ? ['bad', t('Ha fallado', 'Failed')]
        : s.state === 'inactive' ? ['off', t('Detenido', 'Stopped')]
          : ['warn', s.state === 'activating' ? t('Arrancando', 'Starting') : s.state === 'deactivating' ? t('Deteniendo', 'Stopping') : s.state]
  return html`<span class="badge ${kind}">${label}</span>`
}

const setup = () => html`${t('Añade sus nombres a', 'Add their names to')} <code>ALLOWED_SYSTEMD_SERVICES</code>. <a href="#guide">${t('Ver los pasos', 'See the steps')}</a>`

export function services(root: HTMLElement): Cleanup {
  let busy = ''
  const draw = (list: Service[]) => {
    if (!list.length) return put(root, empty(t('Elige qué servicios controlar', 'Choose which services to control'), setup()))
    put(root, html`<ul class="services">${list.map(s => html`<li class="panel">
      <div class="about"><h2>${s.name}</h2>${badge(s)}<p class="muted">${s.description}</p>
        <p class="facts">${s.since && html`<span>${t('Desde hace', 'For')} ${duration(Date.now() / 1000 - s.since)}</span>`}${s.memory > 0 && html`<span>${bytes(s.memory)}</span>`}${s.pid > 0 && html`<span>PID ${s.pid}</span>`}</p></div>
      <div class="row">${s.installed && html`<button class="switch" role="switch" aria-checked="${s.enabled}" data-act="${s.enabled ? 'disable' : 'enable'}" data-name="${s.name}">${t('Arranque automático', 'Start at boot')}</button>`}<a class="button quiet" href="#logs/${s.name}">${icon('logs')}${t('Registros', 'Logs')}</a>
      ${s.installed && (s.state === 'active'
        ? html`<button class="button quiet" data-act="restart" data-name="${s.name}" ${busy && 'disabled'}>${icon('restart')}${t('Reiniciar', 'Restart')}</button><button class="button quiet" data-act="stop" data-name="${s.name}" ${busy && 'disabled'}>${icon('stop')}${t('Detener', 'Stop')}</button>`
        : html`<button class="button" data-act="start" data-name="${s.name}" ${busy && 'disabled'}>${icon('play')}${t('Iniciar', 'Start')}</button>`)}</div></li>`)}</ul>`)
    $$('[data-act]', root).forEach(b => { b.onclick = () => act(b.dataset.name!, b.dataset.act!) })
  }
  const load = async () => {
    if (busy) return
    try {
      const data = await get<{ available: boolean; services: Service[] }>('/services')
      if (busy || !root.isConnected) return
      // Redrawing would drop keyboard focus and a click in progress.
      if (root.contains(document.activeElement) || root.querySelector(':active')) return
      if (data.available) draw(data.services)
      else put(root, empty(t('Este equipo no usa systemd', 'This machine does not use systemd'), t('Los servicios y sus registros solo están disponibles en Linux con systemd.', 'Services and their logs are only available on Linux with systemd.')))
    } catch (error) { if (!root.childElementCount) put(root, empty(t('No se han podido cargar los servicios', 'Could not load services'), (error as Error).message)) }
  }
  async function act(name: string, action: string) {
    if (action === 'stop' && await ask({ title: t(`¿Detener ${name}?`, `Stop ${name}?`), body: html`<p>${t('Dejará de funcionar hasta que lo inicies de nuevo.', 'It will not run again until you start it.')}</p>`, action: t('Detener', 'Stop'), danger: true }) === null) return
    busy = name
    $$<HTMLButtonElement>('[data-act]', root).forEach(b => { b.disabled = true })
    try {
      const result = await api<{ ok: boolean; output: string }>('POST', `/services/${name}`, { action })
      if (result.ok) toast({ start: t(`${name} iniciado`, `${name} started`), stop: t(`${name} detenido`, `${name} stopped`), restart: t(`${name} reiniciado`, `${name} restarted`),
        enable: t(`${name} arrancará con el servidor`, `${name} will start at boot`), disable: t(`${name} ya no arrancará solo`, `${name} will no longer start at boot`) }[action]!)
      else toast(result.output || t(`${name} no ha respondido a la orden.`, `${name} did not respond to the command.`), 'bad')
    } catch (error) { fail(error) }
    busy = ''
    ;(document.activeElement as HTMLElement | null)?.blur()
    await load()
  }
  return every(4000, load)
}
export const servicesSetup = setup
