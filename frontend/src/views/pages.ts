// The mostly static views: activity, guide and settings.
import { api, get, type Action } from '../api'
import { $, $$, html, put } from '../dom'
import { date } from '../format'
import { icon } from '../icons'
import { language, setLanguage, setTheme, t, theme, type Language, type Theme } from '../prefs'
import { ask, empty, fail, toast, type Cleanup } from '../ui'

const nothing: Cleanup = () => {}

const ACTIONS: Record<string, () => string> = {
  setup: () => t('Panel configurado', 'Panel set up'),
  reboot: () => t('Servidor reiniciado', 'Server restarted'),
  key_create: () => t('Clave creada', 'Key created'),
  key_delete: () => t('Clave eliminada', 'Key deleted'),
  service_enable: () => t('Arranque automático activado', 'Start at boot turned on'),
  service_disable: () => t('Arranque automático desactivado', 'Start at boot turned off'),
  login: () => t('Inicio de sesión', 'Sign-in'),
  password: () => t('Contraseña cambiada', 'Password changed'),
  terminal: () => t('Sesión de consola abierta', 'Console session opened'),
  file_edit: () => t('Archivo editado', 'File edited'),
  file_upload: () => t('Archivo subido', 'File uploaded'),
  file_create: () => t('Elemento creado', 'Item created'),
  file_rename: () => t('Nombre cambiado', 'Item renamed'),
  file_delete: () => t('Elemento eliminado', 'Item deleted'),
  service_start: () => t('Servicio iniciado', 'Service started'),
  service_stop: () => t('Servicio detenido', 'Service stopped'),
  service_restart: () => t('Servicio reiniciado', 'Service restarted'),
}

export function activity(root: HTMLElement): Cleanup {
  void get<Action[]>('/activity').then(list => put(root, list.length
    ? html`<div class="panel flush scroll"><table><thead><tr><th>${t('Acción', 'Action')}</th><th>${t('Detalle', 'Detail')}</th><th>${t('Desde', 'From')}</th><th>${t('Fecha', 'Date')}</th></tr></thead><tbody>${list.map(a =>
      html`<tr><td><span class="outcome ${a.ok ? 'ok' : 'bad'}">${icon(a.ok ? 'ok' : 'bad')}${ACTIONS[a.action]?.() ?? a.action}${!a.ok && t(' (fallido)', ' (failed)')}</span></td><td class="mono">${a.detail}</td><td>${a.actor ? t(`Clave ${a.actor}`, `Key ${a.actor}`) : 'Panel'}</td><td class="muted">${date(a.time)}</td></tr>`)}</tbody></table></div>`
    : empty(t('Sin actividad todavía', 'No activity yet'), t('Aquí verás los inicios de sesión y los cambios hechos desde el panel.', 'Sign-ins and changes made from the panel will appear here.')))).catch(fail)
  return nothing
}

export function guide(root: HTMLElement): Cleanup {
  put(root, html`<article class="prose">
    <p class="lead">${t('ServerDock se ejecuta dentro de tu VPS y solo escucha en el propio servidor. Llegas a él por un túnel SSH, así que no hace falta abrir ningún puerto.', 'ServerDock runs inside your VPS and only listens on the server itself. You reach it through an SSH tunnel, so no port has to be opened.')}</p>
    <h2>${t('Entrar desde tu ordenador', 'Open it from your computer')}</h2>
    <p>${t('Deja este comando abierto y visita', 'Keep this command running and visit')} <code>http://localhost:8787</code>.</p>
    <pre>ssh -L 8787:127.0.0.1:8787 ${t('usuario@tu-vps', 'user@your-vps')}</pre>
    <h2>${t('Elegir qué servicios controlar', 'Choose which services to control')}</h2>
    <p>${t('Vuelve a ejecutar el instalador en el VPS con los nombres separados por comas. También actualiza los permisos de systemd.', 'Run the installer on the VPS again with the names separated by commas. It also updates the systemd permissions.')}</p>
    <pre>sudo ./install.sh --services nginx,${t('mi-bot', 'my-bot')}</pre>
    <h2>${t('Activar la consola y los agentes', 'Turn on the console and agents')}</h2>
    <p>${t('Abre una shell con el usuario', 'It opens a shell as the')} <code>serverdock</code>${t(', sin permisos de administrador. Quien inicie sesión en el panel podrá usarla.', ' user, without administrator rights. Anyone who signs in to the panel can use it.')}</p>
    <pre>sudo ./install.sh --terminal on</pre>
    <h2>${t('Iniciar sesión en Claude Code o Codex', 'Sign in to Claude Code or Codex')}</h2>
    <p>${t('Ábrelos desde Agentes y sigue sus instrucciones: muestran un enlace que abres en tu navegador. Si Codex no puede volver al servidor, abre una shell y usa este comando.', 'Open them from Agents and follow their instructions: they show a link that you open in your browser. If Codex cannot get back to the server, open a shell and use this command.')}</p>
    <pre>codex login --device-auth</pre>
    <h2>${t('Dar acceso a otra carpeta', 'Give access to another folder')}</h2>
    <p>${t('Archivos solo ve la carpeta indicada, y el usuario', 'Files only sees the given folder, and the')} <code>serverdock</code> ${t('necesita permiso sobre ella.', 'user needs permission for it.')}</p>
    <pre>sudo ./install.sh --root /srv/${t('mi-bot', 'my-bot')}</pre>
    <h2>${t('Si algo no funciona', 'If something is not working')}</h2>
    <pre>sudo systemctl status serverdock
sudo journalctl -u serverdock -n 50</pre></article>`)
  return nothing
}

export function settings(root: HTMLElement, username: string, refresh: () => void): Cleanup {
  const choice = (name: string, value: string, label: string, current: string) => html`<label><input type="radio" name="${name}" value="${value}" ${value === current && 'checked'}><span>${label}</span></label>`
  put(root, html`<div class="settings">
    <section><h2>${t('Apariencia', 'Appearance')}</h2>
      <fieldset class="segmented"><legend>${t('Tema', 'Theme')}</legend>${choice('theme', 'dark', t('Oscuro', 'Dark'), theme)}${choice('theme', 'light', t('Claro', 'Light'), theme)}</fieldset>
      <fieldset class="segmented"><legend>${t('Idioma', 'Language')}</legend>${choice('language', 'es', 'Español', language)}${choice('language', 'en', 'English', language)}</fieldset></section>
    <section><h2>${t('Contraseña', 'Password')}</h2><p class="muted">${t('Al cambiarla se cierran las demás sesiones.', 'Changing it signs out every other session.')}</p>
      <form><input type="text" name="username" value="${username}" autocomplete="username" hidden>
        <label>${t('Contraseña actual', 'Current password')}<input type="password" name="current" required autocomplete="current-password"></label>
        <label>${t('Contraseña nueva', 'New password')}<input type="password" name="password" required minlength="12" autocomplete="new-password"><small>${t('12 caracteres como mínimo.', 'At least 12 characters.')}</small></label>
        <button class="button">${t('Cambiar contraseña', 'Change password')}</button></form></section>
    <section><h2>${t('Servidor', 'Server')}</h2><p class="muted">${t('Reinicia el VPS completo. Todo lo que corre en él se detendrá durante unos minutos.', 'Restarts the whole VPS. Everything running on it stops for a few minutes.')}</p>
      <button class="button danger" id="reboot">${icon('power')}${t('Reiniciar servidor', 'Restart server')}</button></section></div>`)
  $('#reboot', root).onclick = async () => {
    const hostname = await ask({ title: t('¿Reiniciar el servidor?', 'Restart the server?'), body: html`<p>${t('Escribe el nombre del servidor para confirmarlo. Aparece en General.', 'Type the server name to confirm. It is shown in Overview.')}</p>`, field: { label: t('Nombre del servidor', 'Server name') }, action: t('Reiniciar', 'Restart'), danger: true })
    if (hostname === null) return
    try {
      const result = await api<{ ok: boolean; output: string }>('POST', '/reboot', { hostname })
      if (result.ok) toast(t('El servidor se está reiniciando', 'The server is restarting'))
      else fail(new Error(result.output || t('El servidor no ha aceptado la orden.', 'The server did not accept the command.')))
    } catch (error) { fail(error) }
  }
  $$<HTMLInputElement>('[name=theme]', root).forEach(i => { i.onchange = () => { setTheme(i.value as Theme); refresh() } })
  $$<HTMLInputElement>('[name=language]', root).forEach(i => { i.onchange = () => { setLanguage(i.value as Language); refresh() } })
  const form = $<HTMLFormElement>('form', root)
  form.onsubmit = async event => {
    event.preventDefault()
    const { current, password } = Object.fromEntries(new FormData(form))
    try {
      await api('POST', '/password', { current, password })
      form.reset()
      toast(t('Contraseña cambiada', 'Password changed'))
    } catch (error) { fail(error) }
  }
  return nothing
}
