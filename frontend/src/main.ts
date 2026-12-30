import '@fontsource-variable/instrument-sans/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import './style.css'
import { api, get, onSignedOut, type Agents, type Service, type Session } from './api'
import { $, html, put } from './dom'
import { icon, type Icon } from './icons'
import { language, setLanguage, setTheme, t, theme } from './prefs'
import { openPalette, type Command } from './palette'
import { fail, toast, type Cleanup } from './ui'
import { agents } from './views/agents'
import { connections } from './views/connections'
import { launch, programName, terminal } from './views/console'
import { files } from './views/files'
import { logs } from './views/logs'
import { overview } from './views/overview'
import { activity, guide, settings } from './views/pages'
import { services } from './views/services'

const REPO = 'https://github.com/pablo2611/serverdock'
const DEMO = import.meta.env.MODE === 'demo'
const app = $('#app')
let session: Session | null = null
let cleanup: Cleanup = () => {}

interface View { id: Icon; label: () => string; mount: (el: HTMLElement, rest: string) => Cleanup }
const GROUPS: { label: () => string; views: View[] }[] = [
  { label: () => t('Servidor', 'Server'), views: [
    { id: 'overview', label: () => t('General', 'Overview'), mount: overview },
    { id: 'services', label: () => t('Servicios', 'Services'), mount: services },
    { id: 'logs', label: () => t('Registros', 'Logs'), mount: logs },
    { id: 'files', label: () => t('Archivos', 'Files'), mount: (el, rest) => files(el, rest, session!) },
  ] },
  { label: () => t('Trabajo', 'Work'), views: [
    { id: 'agents', label: () => t('Agentes', 'Agents'), mount: el => agents(el, session!) },
    { id: 'console', label: () => t('Consola', 'Console'), mount: (el, rest) => terminal(el, rest, session!) },
    { id: 'connections', label: () => t('MCP y API', 'MCP and API'), mount: connections },
  ] },
  { label: () => 'Panel', views: [
    { id: 'activity', label: () => t('Actividad', 'Activity'), mount: activity },
    { id: 'guide', label: () => t('Guía', 'Guide'), mount: guide },
    { id: 'settings', label: () => t('Ajustes', 'Settings'), mount: el => settings(el, session!.username, render) },
  ] },
]
const VIEWS = GROUPS.flatMap(g => g.views)

const brand = () => html`<a class="brand" href="#overview"><img src="/favicon.svg" alt="" width="30" height="30">ServerDock</a>`
const toggles = () => html`<button class="icon" data-theme-toggle title="${theme === 'dark' ? t('Usar tema claro', 'Use light theme') : t('Usar tema oscuro', 'Use dark theme')}" aria-label="${theme === 'dark' ? t('Usar tema claro', 'Use light theme') : t('Usar tema oscuro', 'Use dark theme')}">${icon(theme === 'dark' ? 'sun' : 'moon')}</button>
  <button class="icon" data-language-toggle title="${t('Switch to English', 'Cambiar a español')}" aria-label="${t('Switch to English', 'Cambiar a español')}">${icon('language')}</button>`
function wireToggles() {
  $('[data-theme-toggle]').onclick = () => { setTheme(theme === 'dark' ? 'light' : 'dark'); render() }
  $('[data-language-toggle]').onclick = () => { setLanguage(language === 'es' ? 'en' : 'es'); render() }
}

function render() {
  cleanup()
  cleanup = () => {}
  if (session?.state === 'signed_in') renderPanel()
  else if (session) renderAccess(session.state === 'setup')
  else renderOffline()
}

function renderPanel() {
  put(app, html`${DEMO && html`<div class="demo">${t('Demo: el servidor y todos sus datos son simulados.', 'Demo: the server and all its data are simulated.')} <a href="${REPO}/releases/latest" target="_blank" rel="noreferrer">${t('Descargar ServerDock', 'Download ServerDock')}</a></div>`}<div class="shell"><aside>${brand()}<nav aria-label="${t('Secciones', 'Sections')}">${GROUPS.map(g => html`<div class="group"><h2>${g.label()}</h2>${g.views.map(v => html`<a href="#${v.id}" data-id="${v.id}">${icon(v.id)}<span>${v.label()}</span></a>`)}</div>`)}</nav>
      <div class="foot"><a href="${REPO}" target="_blank" rel="noreferrer">${t('Código en GitHub', 'Source on GitHub')}</a></div></aside>
    <main><header class="top"><h1></h1><div class="row"><button class="finder" id="palette">${icon('search')}<span>${t('Buscar o ejecutar', 'Search or run')}</span><kbd>Ctrl K</kbd></button>${toggles()}<button class="icon" id="logout" title="${t('Cerrar sesión', 'Sign out')}" aria-label="${t('Cerrar sesión', 'Sign out')}">${icon('logout')}</button></div></header><div id="view"></div></main></div>`)
  wireToggles()
  $('#palette').onclick = palette
  $('#logout').onclick = async () => { await api('POST', '/logout').catch(() => {}); await refresh() }
  route()
}

function palette() {
  if (session?.state !== 'signed_in') return
  const go = (hash: string) => () => { location.hash = hash }
  const base: Command[] = [
    ...VIEWS.map(v => ({ icon: v.id, label: v.label(), hint: t('Ir a', 'Go to'), run: go(v.id) })),
    { icon: theme === 'dark' ? 'sun' : 'moon', label: theme === 'dark' ? t('Usar tema claro', 'Use light theme') : t('Usar tema oscuro', 'Use dark theme'), run: () => { setTheme(theme === 'dark' ? 'light' : 'dark'); render() } },
    { icon: 'language', label: t('Switch to English', 'Cambiar a español'), run: () => { setLanguage(language === 'es' ? 'en' : 'es'); render() } },
  ]
  // Restarting is recoverable, so it runs directly; stopping stays behind its confirmation in Services.
  const restart = (name: string) => async () => {
    try {
      const result = await api<{ ok: boolean; output: string }>('POST', `/services/${encodeURIComponent(name)}`, { action: 'restart' })
      if (result.ok) toast(t(`${name} reiniciado`, `${name} restarted`))
      else fail(new Error(result.output || t(`${name} no ha respondido a la orden.`, `${name} did not respond to the command.`)))
    } catch (error) { fail(error) }
  }
  const more = async (): Promise<Command[]> => {
    const [list, tools] = await Promise.all([get<{ services: Service[] }>('/services'), get<Agents>('/agents')])
    return [
      ...(tools.enabled ? [{ id: 'shell' as const, installed: true }, ...tools.agents].filter(a => a.installed).map((a): Command => ({ icon: a.id === 'shell' ? 'console' : 'agents', label: t(`Abrir ${programName(a.id)}`, `Open ${programName(a.id)}`), run: () => void launch(a.id) })) : []),
      ...list.services.flatMap((s): Command[] => [
        { icon: 'logs', label: t(`Ver registros de ${s.name}`, `View ${s.name} logs`), run: go(`logs/${s.name}`) },
        ...(s.installed ? [{ icon: 'restart' as const, label: t(`Reiniciar ${s.name}`, `Restart ${s.name}`), run: restart(s.name) }] : []),
      ]),
    ]
  }
  void openPalette(base, more())
}

function route() {
  if (session?.state !== 'signed_in') return
  cleanup()
  const [id, ...rest] = location.hash.slice(1).split('/')
  const view = VIEWS.find(v => v.id === id) ?? VIEWS[0]
  // A new element per visit: late answers from the previous view have nowhere to land.
  const old = $('#view'), next = document.createElement('div')
  next.id = 'view'
  next.className = `view-${view.id}`
  old.replaceWith(next)
  $('h1').textContent = view.label()
  document.title = `${view.label()} · ServerDock`
  document.querySelectorAll<HTMLElement>('nav [data-id]').forEach(a => {
    if (a.dataset.id !== view.id) return a.removeAttribute('aria-current')
    a.setAttribute('aria-current', 'page')
    a.scrollIntoView({ block: 'nearest', inline: 'center' })
  })
  let path = ''
  try { path = rest.map(decodeURIComponent).join('/') } catch { /* malformed link */ }
  cleanup = view.mount(next, path)
}

function renderAccess(setup: boolean) {
  document.title = 'ServerDock'
  put(app, html`<main class="access"><div class="access-top">${brand()}<div class="row">${toggles()}</div></div>
    <form><h1>${setup ? t('Prepara tu panel', 'Set up your panel') : t('Entra en tu servidor', 'Sign in to your server')}</h1>
      ${setup && html`<p class="muted">${t('El código está en el registro del servidor:', 'The code is in the server log:')}</p><pre>sudo journalctl -u serverdock | grep code</pre>
        <label>${t('Código de instalación', 'Setup code')}<input name="code" required autocomplete="off" spellcheck="false" class="mono"></label>`}
      <label>${t('Usuario', 'Username')}<input name="username" required maxlength="64" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
      <label>${t('Contraseña', 'Password')}<input name="password" type="password" required ${setup && 'minlength=12'} autocomplete="${setup ? 'new-password' : 'current-password'}">${setup && html`<small>${t('12 caracteres como mínimo.', 'At least 12 characters.')}</small>`}</label>
      <p class="error" role="alert"></p>
      <button class="button">${setup ? t('Crear administrador', 'Create administrator') : t('Entrar', 'Sign in')}</button></form>
    <a href="${REPO}" target="_blank" rel="noreferrer">${t('Código en GitHub', 'Source on GitHub')}</a></main>`)
  wireToggles()
  const form = $<HTMLFormElement>('form'), button = $<HTMLButtonElement>('form .button')
  $('input', form).focus()
  form.onsubmit = async event => {
    event.preventDefault()
    button.disabled = true
    try {
      await api('POST', setup ? '/setup' : '/login', Object.fromEntries(new FormData(form)))
      await refresh()
    } catch (error) { $('.error').textContent = (error as Error).message }
    button.disabled = false
  }
}

function renderOffline() {
  put(app, html`<main class="access"><div class="access-top">${brand()}<div class="row">${toggles()}</div></div><div class="offline"><h1>${t('Sin conexión con el servidor', 'No connection to the server')}</h1>
    <p class="muted">${t('Comprueba que ServerDock está en marcha y que el túnel SSH sigue abierto.', 'Check that ServerDock is running and that the SSH tunnel is still open.')}</p><button class="button" id="retry">${t('Reintentar', 'Try again')}</button></div></main>`)
  wireToggles()
  $('#retry').onclick = refresh
}

async function refresh() {
  session = await get<Session>('/session').catch(() => null)
  render()
}

onSignedOut(() => { if (session?.state === 'signed_in') void refresh() })
addEventListener('hashchange', route)
addEventListener('keydown', event => {
  if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && session?.state === 'signed_in') {
    // Inside the console Ctrl+K belongs to the shell.
    if (event.ctrlKey && (event.target as Element).closest?.('.screen')) return
    event.preventDefault()
    palette()
  }
})
void refresh()
