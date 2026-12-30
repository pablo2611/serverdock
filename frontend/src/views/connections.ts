import { api, get, type Key } from '../api'
import { $, $$, html, put } from '../dom'
import { date } from '../format'
import { icon } from '../icons'
import { t } from '../prefs'
import { ask, copy, fail, toast, type Cleanup } from '../ui'

const TOOLS: [string, () => string, boolean][] = [
  ['server_status', () => t('Métricas y procesos', 'Metrics and processes'), false],
  ['list_services', () => t('Estado de los servicios', 'State of the services'), false],
  ['read_logs', () => t('Registros recientes de un servicio', 'Recent logs of a service'), false],
  ['list_files, read_file', () => t('Explorar y leer archivos', 'Browse and read files'), false],
  ['recent_activity', () => t('Historial del panel', 'Panel history'), false],
  ['control_service', () => t('Iniciar, detener, reiniciar y arranque automático', 'Start, stop, restart and start at boot'), true],
  ['write_file, create_folder, rename_path, delete_path', () => t('Cambiar archivos', 'Change files'), true],
]

const ORIGIN = import.meta.env.MODE === 'demo' ? 'http://localhost:8787' : location.origin

const snippets = (key: string): { name: string; note: () => string; code: string }[] => {
  const url = `${ORIGIN}/mcp`
  return [
    { name: 'Claude Code', note: () => t('Ejecútalo en la terminal de tu ordenador.', 'Run it in your computer’s terminal.'),
      code: `claude mcp add --transport http --scope user serverdock ${url} --header "Authorization: Bearer ${key}"` },
    { name: 'Codex', note: () => t('Añádelo al archivo ~/.codex/config.toml de tu ordenador.', 'Add it to the ~/.codex/config.toml file on your computer.'),
      code: `[mcp_servers.serverdock]\nurl = "${url}"\nhttp_headers = { "Authorization" = "Bearer ${key}" }` },
    { name: t('Otro cliente MCP', 'Another MCP client'), note: () => t('Sirve para clientes que se configuran con JSON.', 'For clients that are configured with JSON.'),
      code: JSON.stringify({ mcpServers: { serverdock: { type: 'http', url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2) },
    { name: 'API', note: () => t('Llama a la API desde tus scripts.', 'Call the API from your scripts.'),
      code: `curl -H "Authorization: Bearer ${key}" ${ORIGIN}/api/metrics` },
  ]
}

const ENDPOINTS: [string, string, () => string][] = [
  ['GET', '/api/metrics', () => t('Métricas y su historial', 'Metrics and their history')],
  ['GET', '/api/processes', () => t('Procesos con más consumo', 'Busiest processes')],
  ['GET', '/api/services', () => t('Estado de los servicios', 'State of the services')],
  ['POST', '/api/services/{name}', () => '{"action": "restart"}'],
  ['GET', '/api/services/{name}/logs?lines=100', () => t('Registros recientes', 'Recent logs')],
  ['GET', '/api/files?path=/', () => t('Contenido de una carpeta', 'Contents of a folder')],
  ['GET', '/api/files/download?path=/a.txt', () => t('Descargar un archivo', 'Download a file')],
  ['POST', '/api/files/upload?path=/', () => t('Subir un archivo (campo file)', 'Upload a file (field: file)')],
  ['DELETE', '/api/files?path=/a.txt', () => t('Eliminar un archivo o carpeta', 'Delete a file or folder')],
  ['GET', '/api/activity', () => t('Historial del panel', 'Panel history')],
]

export function connections(root: HTMLElement): Cleanup {
  let secret = '', tab = 0
  put(root, html`<p class="lead">${t('Conecta Claude Code, Codex, otros clientes MCP o tus propios scripts con una clave.', 'Connect Claude Code, Codex, other MCP clients or your own scripts with a key.')}</p>
    <div class="columns uneven"><section class="panel"><header><h2>${t('Conectar', 'Connect')}</h2></header><div id="guide"></div></section>
      <section class="panel"><header><h2>${t('Claves', 'Keys')}</h2></header>
        <form id="new"><label>${t('Nombre', 'Name')}<input name="name" required maxlength="60" autocomplete="off" placeholder="${t('mi-portátil', 'my-laptop')}"></label>
          <fieldset class="choices"><legend>${t('Permiso', 'Permission')}</legend>
            <label><input type="radio" name="control" value="" checked><span><b>${t('Solo lectura', 'Read only')}</b><small>${t('Ve métricas, servicios, registros y archivos.', 'Sees metrics, services, logs and files.')}</small></span></label>
            <label><input type="radio" name="control" value="1"><span><b>${t('Control total', 'Full control')}</b><small>${t('También cambia servicios y archivos, y puede borrarlos.', 'Also changes services and files, and can delete them.')}</small></span></label></fieldset>
          <button class="button">${icon('plus')}${t('Crear clave', 'Create key')}</button></form>
        <ul class="plain keys"></ul></section></div>
    <div class="columns"><section class="panel"><header><h2>${t('Herramientas MCP', 'MCP tools')}</h2></header><ul class="plain">${TOOLS.map(([name, about, control]) => html`<li><span><code>${name}</code><small>${about()}</small></span>${control && html`<span class="badge warn">${t('Control', 'Control')}</span>`}</li>`)}</ul></section>
      <section class="panel"><header><h2>API</h2></header><ul class="plain">${ENDPOINTS.map(([method, path, about]) => html`<li><span><code>${method} ${path}</code><small>${about()}</small></span></li>`)}</ul></section></div>`)

  function drawGuide() {
    const list = snippets(secret || t('TU_CLAVE', 'YOUR_KEY')), current = list[tab]
    put($('#guide', root), html`${secret ? html`<div class="secret"><p>${t('Tu clave nueva. Cópiala ahora: no se volverá a mostrar.', 'Your new key. Copy it now: it will not be shown again.')}</p><div class="code"><pre>${secret}</pre><button class="icon" data-copy="key" aria-label="${t('Copiar clave', 'Copy key')}">${icon('copy')}</button></div></div>`
        : html`<p class="muted">${t('Crea una clave y aquí aparecerán las instrucciones ya rellenas.', 'Create a key and the instructions here will be filled in.')}</p>`}
      <div class="segmented">${list.map((s, i) => html`<label><input type="radio" name="client" value="${i}" ${i === tab && 'checked'}><span>${s.name}</span></label>`)}</div>
      <p class="muted">${current.note()}</p><div class="code"><pre>${current.code}</pre><button class="icon" data-copy="code" aria-label="${t('Copiar', 'Copy')}">${icon('copy')}</button></div>
      ${tab < 3 && html`<p class="muted">${t('Mantén abierto el túnel SSH mientras lo uses.', 'Keep the SSH tunnel open while you use it.')}</p>`}`)
    $$<HTMLInputElement>('[name=client]', root).forEach(i => { i.onchange = () => { tab = Number(i.value); drawGuide(); $<HTMLInputElement>(`[name=client][value="${tab}"]`, root).focus() } })
    $$('[data-copy]', root).forEach(b => { b.onclick = () => copy(b.dataset.copy === 'key' ? secret : current.code) })
  }

  async function drawKeys() {
    try {
      const keys = await get<Key[]>('/keys')
      put($('.keys', root), html`${keys.map(k => html`<li><span><b>${k.name}</b><small>${k.control ? t('Control total', 'Full control') : t('Solo lectura', 'Read only')}. ${k.used ? html`${t('Último uso:', 'Last used:')} ${date(k.used)}` : t('Sin usar', 'Never used')}</small></span><button class="icon" data-id="${k.id}" data-name="${k.name}" title="${t('Eliminar', 'Delete')}" aria-label="${t('Eliminar', 'Delete')} ${k.name}">${icon('trash')}</button></li>`)}`)
      $$('[data-id]', root).forEach(b => { b.onclick = async () => {
        if (await ask({ title: t(`¿Eliminar la clave ${b.dataset.name}?`, `Delete the key ${b.dataset.name}?`), body: html`<p>${t('Lo que la use dejará de tener acceso al instante.', 'Whatever uses it will lose access immediately.')}</p>`, action: t('Eliminar', 'Delete'), danger: true }) === null) return
        try { await api('DELETE', `/keys/${b.dataset.id}`); toast(t('Clave eliminada', 'Key deleted')) } catch (error) { fail(error) }
        await drawKeys()
      } })
    } catch (error) { fail(error) }
  }

  const form = $<HTMLFormElement>('#new', root)
  form.onsubmit = async event => {
    event.preventDefault()
    const data = new FormData(form)
    try {
      secret = (await api<{ key: string }>('POST', '/keys', { name: data.get('name'), control: Boolean(data.get('control')) })).key
      form.reset()
      drawGuide()
      $('.secret', root).scrollIntoView({ block: 'nearest' })
      await drawKeys()
    } catch (error) { fail(error) }
  }
  drawGuide()
  void drawKeys()
  return () => { secret = '' }
}
