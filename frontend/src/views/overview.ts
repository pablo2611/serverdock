import { get, type Metrics, type Process, type Sample, type Service } from '../api'
import { chart } from '../chart'
import { $, html, put } from '../dom'
import { bytes, clock, decimal, duration, percent, rate } from '../format'
import { icon } from '../icons'
import { t } from '../prefs'
import { every, type Cleanup } from '../ui'
import { badge } from './services'

/** The headline says what needs attention, worst first. */
function verdict(m: Metrics, services: Service[]): { level: 'ok' | 'warn' | 'bad'; text: string } {
  const failed = services.filter(s => s.state === 'failed')
  const recent = m.samples.slice(-15)
  const cpu = recent.reduce((sum, s) => sum + s.cpu, 0) / (recent.length || 1)
  if (failed.length) return { level: 'bad', text: failed.length === 1
    ? t(`El servicio ${failed[0].name} ha fallado.`, `The ${failed[0].name} service has failed.`)
    : t(`${failed.length} servicios han fallado.`, `${failed.length} services have failed.`) }
  if (m.disk.percent >= 90) return { level: m.disk.percent >= 95 ? 'bad' : 'warn', text: t(`Queda poco disco: ${bytes(m.disk.total - m.disk.used)} libres.`, `Disk is running low: ${bytes(m.disk.total - m.disk.used)} free.`) }
  if (m.memory.percent >= 90) return { level: 'warn', text: t(`La memoria está al ${percent(m.memory.percent)}.`, `Memory is at ${percent(m.memory.percent)}.`) }
  if (cpu >= 90) return { level: 'warn', text: t('La CPU lleva un rato al límite.', 'The CPU has been maxed out for a while.') }
  return { level: 'ok', text: t('Todo funciona con normalidad.', 'Everything is running normally.') }
}

export function overview(root: HTMLElement): Cleanup {
  put(root, html`
    <section class="verdict" aria-live="polite"><p class="headline">${t('Leyendo el servidor…', 'Reading the server…')}</p><p class="facts"></p></section>
    <section class="readings"></section>
    <div class="columns">
      <section class="panel"><header><h2>${t('CPU y memoria', 'CPU and memory')}</h2><span class="muted">${t('Últimos 10 minutos', 'Last 10 minutes')}</span></header><div id="load"></div></section>
      <section class="panel"><header><h2>${t('Red', 'Network')}</h2><span class="muted">${t('Últimos 10 minutos', 'Last 10 minutes')}</span></header><div id="network"></div></section>
    </div>
    <details class="table-view"><summary>${t('Ver los datos en tabla', 'View the data as a table')}</summary><div class="scroll" id="table"></div></details>
    <div class="columns uneven">
      <section class="panel"><header><h2>${t('Procesos con más consumo', 'Busiest processes')}</h2></header><div class="scroll" id="processes"></div></section>
      <section class="panel"><header><h2>${t('Servicios', 'Services')}</h2><a href="#services">${t('Gestionar', 'Manage')}</a></header><div id="services"></div></section>
    </div>`)

  const drawLoad = chart($('#load', root), { max: 100, format: percent, label: t('Uso de CPU y memoria', 'CPU and memory usage'),
    series: [{ key: 'cpu', label: 'CPU' }, { key: 'memory', label: t('Memoria', 'Memory') }] })
  const drawNetwork = chart($('#network', root), { format: rate, label: t('Tráfico de red', 'Network traffic'),
    series: [{ key: 'rx', label: t('Recibido', 'Received') }, { key: 'tx', label: t('Enviado', 'Sent') }] })
  let samples: Sample[] = [], services: Service[] = []

  const table = $<HTMLDetailsElement>('.table-view', root)
  const drawTable = () => {
    if (!table.open) return
    const rows = samples.filter((_, i) => (samples.length - 1 - i) % 15 === 0).reverse()
    put($('#table', root), html`<table><thead><tr><th>${t('Hora', 'Time')}</th><th class="n">CPU</th><th class="n">${t('Memoria', 'Memory')}</th><th class="n">${t('Recibido', 'Received')}</th><th class="n">${t('Enviado', 'Sent')}</th></tr></thead>
      <tbody>${rows.map(s => html`<tr><td>${clock(s.time)}</td><td class="n">${percent(s.cpu)}</td><td class="n">${percent(s.memory)}</td><td class="n">${rate(s.rx)}</td><td class="n">${rate(s.tx)}</td></tr>`)}</tbody></table>`)
  }
  table.ontoggle = drawTable

  const reading = (label: string, value: string, note: string, used?: number) => html`<div><span class="muted">${label}</span><strong>${value}</strong>
    ${used !== undefined && html`<div class="meter ${used >= 95 ? 'bad' : used >= 90 ? 'warn' : ''}"><i style="width:${Math.min(used, 100)}%"></i></div>`}<small>${note}</small></div>`

  const stopMetrics = every(2000, async () => {
    try {
      const m = await get<Metrics>(`/metrics?since=${samples.length ? samples[samples.length - 1].time : 0}`)
      samples = m.samples = [...samples, ...m.samples].slice(-300)
      if (!root.isConnected || !samples.length) return
      const now = samples[samples.length - 1], state = verdict(m, services)
      $('.verdict', root).dataset.level = state.level
      const headline = $('.headline', root)
      if (headline.textContent !== state.text) headline.textContent = state.text
      put($('.facts', root), html`<b>${m.hostname}</b><span>${m.system}</span><span>${t('Encendido hace', 'Up for')} ${duration(m.uptime)}</span>`)
      put($('.readings', root), html`
        ${reading('CPU', percent(now.cpu), m.cores === 1 ? t('1 núcleo', '1 core') : t(`${m.cores} núcleos`, `${m.cores} cores`), now.cpu)}
        ${reading(t('Memoria', 'Memory'), percent(m.memory.percent), t(`${bytes(m.memory.used)} de ${bytes(m.memory.total)}`, `${bytes(m.memory.used)} of ${bytes(m.memory.total)}`), m.memory.percent)}
        ${reading(t('Disco', 'Disk'), percent(m.disk.percent), t(`${bytes(m.disk.used)} de ${bytes(m.disk.total)}`, `${bytes(m.disk.used)} of ${bytes(m.disk.total)}`), m.disk.percent)}
        ${reading(t('Carga media', 'Load average'), decimal(m.load[0]), t(`${decimal(m.load[1])} en 5 min, ${decimal(m.load[2])} en 15 min`, `${decimal(m.load[1])} over 5 min, ${decimal(m.load[2])} over 15 min`))}`)
      drawLoad(samples); drawNetwork(samples); drawTable()
    } catch (error) {
      if (!root.isConnected) return
      $('.verdict', root).dataset.level = 'bad'
      $('.headline', root).textContent = (error as Error).message
    }
  })
  const stopRest = every(5000, async () => {
    try {
      const [processes, list] = await Promise.all([get<Process[]>('/processes'), get<{ available: boolean; services: Service[] }>('/services')])
      services = list.services
      if (!root.isConnected) return
      put($('#processes', root), html`<table><thead><tr><th>${t('Proceso', 'Process')}</th><th>${t('Usuario', 'User')}</th><th class="n">CPU</th><th class="n">${t('Memoria', 'Memory')}</th></tr></thead>
        <tbody>${processes.map(p => html`<tr><td title="PID ${p.pid}">${p.name}</td><td class="muted">${p.user}</td><td class="n">${percent(p.cpu)}</td><td class="n">${bytes(p.memory)}</td></tr>`)}</tbody></table>`)
      put($('#services', root), services.length
        ? html`<ul class="plain">${services.map(s => html`<li><a href="#logs/${s.name}">${s.name}${icon('chevron')}</a>${badge(s)}</li>`)}</ul>`
        : html`<p class="muted">${t('Ningún servicio configurado.', 'No services configured.')} <a href="#guide">${t('Cómo añadirlos', 'How to add them')}</a></p>`)
    } catch { /* the metrics loop reports connection problems */ }
  })
  return () => { stopMetrics(); stopRest() }
}
