import { t } from './prefs'

export interface Session {
  state: 'setup' | 'signed_out' | 'signed_in'
  username: string; terminal: boolean; root: string; max_upload_mb: number
}
export interface Sample { time: number; cpu: number; memory: number; rx: number; tx: number }
export interface Usage { total: number; used: number; percent: number }
export interface Metrics {
  hostname: string; system: string; cores: number; load: number[]; uptime: number
  memory: Usage; swap: Usage; disk: Usage; samples: Sample[]
}
export interface Process { pid: number; name: string; user: string; cpu: number; memory: number }
export interface Entry { name: string; directory: boolean; link: boolean; size: number; modified: number }
export interface Service {
  name: string; installed: boolean; description: string; state: string; detail: string
  pid: number; memory: number; since: number | null; enabled: boolean
}
export interface LogEntry { time: number; level: 'error' | 'warning' | 'info' | 'debug'; message: string }
export interface Action { time: number; action: string; detail: string; ok: boolean; actor: string }
export type Program = 'shell' | 'claude' | 'codex' | 'install-claude' | 'install-codex'
export interface TerminalSession { id: string; program: Program; folder: string; started: number }
export interface Agents { enabled: boolean; npm: boolean; agents: { id: 'claude' | 'codex'; installed: boolean; version: string }[] }
export interface Key { id: number; name: string; control: boolean; created: number; used: number | null }

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string) { super(describe(code)); this.status = status; this.code = code }
}

const describe = (code: string): string => ({
  offline: t('No se puede contactar con el servidor. Comprueba que ServerDock está en marcha.', 'Cannot reach the server. Check that ServerDock is running.'),
  wrong_credentials: t('Usuario o contraseña incorrectos.', 'Incorrect username or password.'),
  wrong_password: t('La contraseña actual no es correcta.', 'The current password is not correct.'),
  wrong_code: t('Ese código no es correcto. Copia el último que aparece en el registro del servidor.', 'That code is not correct. Copy the latest one from the server log.'),
  too_many_attempts: t('Demasiados intentos fallidos. Espera 15 minutos.', 'Too many failed attempts. Wait 15 minutes.'),
  already_set_up: t('Este panel ya tiene administrador. Recarga la página.', 'This panel already has an administrator. Reload the page.'),
  outside_root: t('Esa ruta está fuera de la carpeta permitida.', 'That path is outside the allowed folder.'),
  not_found: t('Ya no existe. Actualiza la carpeta.', 'It no longer exists. Refresh the folder.'),
  exists: t('Ya existe un elemento con ese nombre.', 'Something with that name already exists.'),
  invalid_name: t('Ese nombre no es válido.', 'That name is not valid.'),
  changed_on_disk: t('El archivo cambió en el servidor después de abrirlo. Copia tus cambios y vuelve a abrirlo.', 'The file changed on the server after you opened it. Copy your changes and open it again.'),
  too_large_to_edit: t('Supera 1 MB. Descárgalo para editarlo.', 'It is over 1 MB. Download it to edit it.'),
  not_text: t('No es un archivo de texto. Descárgalo para abrirlo.', 'It is not a text file. Download it to open it.'),
  upload_too_large: t('El archivo supera el tamaño máximo de subida.', 'The file is over the upload size limit.'),
  permission_denied: t('El usuario de ServerDock no tiene permiso sobre ese elemento.', 'The ServerDock user has no permission for that item.'),
  service_not_allowed: t('Ese servicio no está en la lista permitida.', 'That service is not on the allowed list.'),
  terminal_off: t('La consola está desactivada en este servidor.', 'The console is turned off on this server.'),
  too_many_terminals: t('Hay 12 sesiones abiertas. Cierra alguna antes de abrir otra.', 'There are 12 open sessions. Close one before opening another.'),
  not_installed: t('No está instalado en el servidor.', 'It is not installed on the server.'),
  key_not_found: t('Esa clave ya no existe.', 'That key no longer exists.'),
  wrong_hostname: t('El nombre no coincide. No se ha reiniciado nada.', 'The name does not match. Nothing was restarted.'),
  no_systemd: t('Este equipo no usa systemd.', 'This machine does not use systemd.'),
} as Record<string, string>)[code] ?? t('Algo ha fallado en el servidor.', 'Something failed on the server.')

let signedOut = () => {}
export const onSignedOut = (handler: () => void) => { signedOut = handler }

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api' + path, {
      method,
      ...(body instanceof FormData ? { body }
        : body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    })
  } catch { throw new ApiError(0, 'offline') }
  // A proxy with no backend behind it answers with a page or a 5xx, not JSON.
  const data = await response.json().catch(() => null)
  if (response.ok && data !== null) return data as T
  const code = data === null ? 'offline' : typeof data.detail === 'string' ? data.detail : ''
  if (code === 'signed_out') signedOut()
  throw new ApiError(response.status, code)
}
export const get = <T>(path: string) => api<T>('GET', path)
export const q = (path: string) => encodeURIComponent(path)
export const socket = (path: string) => new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api${path}`)
