import type { Terminal } from '@xterm/xterm'
import { api, get, socket, type Agents, type Program, type Session, type TerminalSession } from '../api'
import { $, $$, html, put } from '../dom'
import { icon } from '../icons'
import { t } from '../prefs'
import { ask, empty, fail, type Cleanup } from '../ui'

const THEME = {
  background: '#0b0f0e', foreground: '#dfe8e5', cursor: '#5ad7a4', cursorAccent: '#0b0f0e', selectionBackground: '#2c4a41',
  black: '#24332f', red: '#f08a84', green: '#5ad7a4', yellow: '#e3b95f', blue: '#7db4ee', magenta: '#d79ad6', cyan: '#67cdd0', white: '#dfe8e5',
  brightBlack: '#7f938c', brightRed: '#ffa9a4', brightGreen: '#8aebc3', brightYellow: '#f4d488', brightBlue: '#a7cdf7', brightMagenta: '#ebbbea', brightCyan: '#95e2e4', brightWhite: '#ffffff',
}

export const programName = (program: Program) => ({
  shell: 'Shell', claude: 'Claude Code', codex: 'Codex',
  'install-claude': t('Instalar Claude Code', 'Install Claude Code'), 'install-codex': t('Instalar Codex', 'Install Codex'),
})[program]

export const terminalOff = () => empty(t('La consola está desactivada', 'The console is turned off'),
  html`${t('La consola y los agentes dan a quien inicie sesión acceso a una shell del servidor. Para activarlos, ejecuta en el VPS', 'The console and agents give anyone who signs in a shell on the server. To turn them on, run on the VPS')} <code>sudo ./install.sh --terminal on</code>`)

/** Starts a program and shows it. */
export async function launch(program: Program, folder = '/') {
  try {
    const session = await api<TerminalSession>('POST', '/terminals', { program, folder })
    location.hash = `console/${session.id}`
  } catch (error) { fail(error) }
}

export function terminal(root: HTMLElement, selected: string, session: Session): Cleanup {
  if (!session.terminal) { put(root, terminalOff()); return () => {} }
  let ws: WebSocket | undefined, term: Terminal | undefined, observer: ResizeObserver | undefined, stopped = false, retry = 0
  void (async () => {
    let sessions: TerminalSession[], agents: Agents
    try { [sessions, agents] = await Promise.all([get<TerminalSession[]>('/terminals'), get<Agents>('/agents')]) } catch (error) {
      return put(root, empty(t('No se ha podido cargar la consola', 'Could not load the console'), (error as Error).message))
    }
    if (stopped) return
    const current = sessions.find(s => s.id === selected) ?? sessions[sessions.length - 1]
    const starters: Program[] = ['shell', ...agents.agents.filter(a => a.installed).map(a => a.id)]
    put(root, html`<div class="tabs"><div class="tablist">${sessions.map(s => html`<span class="tab ${s === current && 'active'}"><a href="#console/${s.id}" ${s === current && html`aria-current="page"`}>${programName(s.program)}<small>${s.folder === '/' ? '' : s.folder.split('/').pop()}</small></a><button class="icon" data-close="${s.id}" aria-label="${t('Cerrar', 'Close')} ${programName(s.program)}" title="${t('Cerrar', 'Close')}">${icon('close')}</button></span>`)}</div>
        <div class="row">${starters.map(p => html`<button class="button quiet" data-start="${p}">${icon('plus')}${programName(p)}</button>`)}</div></div>
      ${current ? html`<div class="console-frame"><div class="screen"></div><div class="ended" hidden><p>${t('La sesión ha terminado.', 'The session has ended.')}</p><button class="button">${t('Cerrar pestaña', 'Close tab')}</button></div></div>`
        : empty(t('No hay sesiones abiertas', 'No open sessions'), t('Abre una con los botones de arriba. Seguirá funcionando aunque cierres el navegador.', 'Open one with the buttons above. It keeps running even if you close the browser.'))}`)
    $$('[data-start]', root).forEach(b => { b.onclick = () => launch(b.dataset.start as Program) })
    $$('[data-close]', root).forEach(b => { b.onclick = async () => {
      if (await ask({ title: t('¿Cerrar esta sesión?', 'Close this session?'), body: html`<p>${t('Se detendrá el programa que se esté ejecutando en ella.', 'The program running in it will be stopped.')}</p>`, action: t('Cerrar sesión', 'Close session'), danger: true }) === null) return
      await api('DELETE', `/terminals/${b.dataset.close}`).catch(fail)
      reload(b.dataset.close === current?.id ? '' : current?.id)
    } })
    if (current) await connect(current)
  })()

  const reload = (id = '') => {
    const target = `#console${id && `/${id}`}`
    if (location.hash === target) dispatchEvent(new HashChangeEvent('hashchange'))
    else location.hash = target
  }

  async function connect(current: TerminalSession) {
    const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/xterm/css/xterm.css')])
    await document.fonts.load("14px 'JetBrains Mono Variable'")
    if (stopped) return
    const fit = new FitAddon(), screen = $('.screen', root), ended = $('.ended', root)
    term = new Terminal({ fontFamily: "'JetBrains Mono Variable', monospace", fontSize: 14, lineHeight: 1.2, cursorBlink: true, scrollback: 5000, theme: THEME })
    term.loadAddon(fit)
    term.open(screen)
    fit.fit()
    const send = (message: object) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)) }
    term.onData(input => send({ input }))
    term.onResize(({ cols, rows }) => send({ size: [cols, rows] }))
    observer = new ResizeObserver(() => fit.fit())
    observer.observe(screen)
    $('button', ended).onclick = () => reload()
    const open = () => {
      term!.reset()
      ws = socket(`/terminals/${current.id}`)
      ws.binaryType = 'arraybuffer'
      ws.onopen = () => {
        // A brief change of size makes full-screen programs repaint over the replayed history.
        send({ size: [term!.cols, Math.max(2, term!.rows - 1)] })
        setTimeout(() => send({ size: [term!.cols, term!.rows] }), 150)
        term!.focus()
      }
      ws.onmessage = e => term!.write(new Uint8Array(e.data))
      ws.onclose = e => {
        if (stopped) return
        if (e.code === 4404) ended.hidden = false
        else if (e.code === 4401) void get('/terminals').catch(() => {})
        else retry = setTimeout(open, 2000)
      }
    }
    open()
  }
  return () => { stopped = true; clearTimeout(retry); observer?.disconnect(); ws?.close(); term?.dispose() }
}
