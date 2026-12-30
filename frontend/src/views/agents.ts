import { get, type Agents, type Entry, type Program, type Session, type TerminalSession } from '../api'
import { $, $$, html, put } from '../dom'
import { duration } from '../format'
import { icon } from '../icons'
import { t } from '../prefs'
import { empty, type Cleanup } from '../ui'
import { launch, programName, terminalOff } from './console'

const ABOUT = {
  claude: () => t('El agente de programación de Anthropic.', 'The coding agent from Anthropic.'),
  codex: () => t('El agente de programación de OpenAI.', 'The coding agent from OpenAI.'),
}

export function agents(root: HTMLElement, session: Session): Cleanup {
  void (async () => {
    let data: Agents, open: TerminalSession[], entries: Entry[]
    try {
      [data, open, { entries }] = await Promise.all([get<Agents>('/agents'), get<TerminalSession[]>('/terminals'), get<{ entries: Entry[] }>('/files?path=/')])
    } catch (error) { return put(root, empty(t('No se han podido cargar los agentes', 'Could not load agents'), (error as Error).message)) }
    if (!root.isConnected) return
    const running = open.filter(s => s.program === 'claude' || s.program === 'codex')
    const folders = entries.filter(e => e.directory && !e.link)
    put(root, html`<p class="lead">${t('Trabaja en tus proyectos con un agente que se ejecuta dentro del servidor. Sigue trabajando aunque cierres el navegador.', 'Work on your projects with an agent that runs inside the server. It keeps going even if you close the browser.')}</p>
      ${data.enabled ? html`<label class="inline">${t('Trabajar en', 'Work in')}<select id="folder"><option value="/">${session.root}</option>${folders.map(f => html`<option value="/${f.name}">${f.name}</option>`)}</select></label>
      <div class="columns">${data.agents.map(a => html`<section class="panel agent"><h2>${programName(a.id)}</h2><p class="muted">${ABOUT[a.id]()}</p>
          <p>${a.installed ? html`<span class="badge ok">${t('Instalado', 'Installed')}</span> <span class="muted">${a.version}</span>` : html`<span class="badge off">${t('No instalado', 'Not installed')}</span>`}</p>
          <div class="row">${a.installed ? html`<button class="button" data-launch="${a.id}">${icon('play')}${t('Abrir', 'Open')}</button><button class="button quiet" data-launch="install-${a.id}">${t('Actualizar', 'Update')}</button>`
            : html`<button class="button" data-launch="install-${a.id}" ${!data.npm && 'disabled'}>${icon('download')}${t('Instalar', 'Install')}</button>${!data.npm && html`<small>${t('Hace falta npm en el servidor.', 'npm is needed on the server.')}</small>`}`}</div></section>`)}</div>
      ${running.length > 0 && html`<section class="panel"><header><h2>${t('Trabajando ahora', 'Working now')}</h2></header><ul class="plain">${running.map(s => html`<li><a href="#console/${s.id}">${programName(s.program)}${icon('chevron')}</a><span class="muted">${s.folder === '/' ? session.root : s.folder.slice(1)}, ${t('desde hace', 'for')} ${duration(Date.now() / 1000 - s.started)}</span></li>`)}</ul></section>`}`
      : terminalOff()}
      <section class="callout"><div><h2>${t('¿Ya usas Claude Code o Codex en tu ordenador?', 'Already using Claude Code or Codex on your computer?')}</h2><p class="muted">${t('Conéctalos a este servidor por MCP y pídeles que revisen registros, servicios o archivos.', 'Connect them to this server through MCP and ask them to check logs, services or files.')}</p></div><a class="button quiet" href="#connections">${icon('connections')}${t('Conectar', 'Connect')}</a></section>`)
    $$('[data-launch]', root).forEach(b => { b.onclick = () => {
      const program = b.dataset.launch as Program
      void launch(program, program.startsWith('install') ? '/' : $<HTMLSelectElement>('#folder', root).value)
    } })
  })()
  return () => {}
}
