// Demo: the real interface on an invented server that lives only in this page.
// demo.html loads this before main.ts, so the interface finds these replacements in place.
// Built with `npm run build:demo` into one HTML file that opens without a server.
import type { Action, Entry, Key, Process, Program, Sample, Service, TerminalSession } from './api'

const GB = 1024 ** 3, MB = 1024 ** 2
const now = () => Date.now() / 1000
const wave = (time: number, period: number) => Math.sin(time / period)
const sample = (time: number): Sample => ({
  time,
  cpu: Math.max(3, 18 + 9 * wave(time, 47) + 6 * (Math.random() - 0.5) + (time % 310 < 36 ? 38 : 0)),
  memory: 46 + 2 * wave(time, 160),
  rx: 90e3 + 60e3 * wave(time, 60) + Math.random() * 4e4,
  tx: 45e3 + 30e3 * wave(time, 35) + Math.random() * 2e4,
})
const samples = Array.from({ length: 300 }, (_, i) => sample(now() - 600 + 2 * i))
setInterval(() => { samples.push(sample(now())); samples.shift() }, 2000)

const service = (name: string, description: string, state: string, pid: number, memory: number, age: number): Service =>
  ({ name, installed: true, description, state, detail: '', pid, memory: memory * MB, since: state === 'active' ? now() - age : null, enabled: state === 'active' })
const services = [
  service('web-app', 'Example web application', 'active', 1302, 164, 93e3),
  service('nginx', 'Web server and reverse proxy', 'active', 702, 38, 1987e3),
  service('postgresql', 'PostgreSQL database', 'active', 811, 412, 1987e3),
  service('backup', 'Daily backup', 'inactive', 0, 0, 0),
]
const processes: Process[] = ([['postgres', 'postgres', 6.2, 412], ['node', 'web', 4.8, 164], ['nginx', 'www-data', 1.9, 38], ['uvicorn', 'serverdock', 1.1, 61],
  ['systemd-journald', 'root', 0.4, 52], ['systemd', 'root', 0.1, 13], ['sshd', 'root', 0, 9], ['cron', 'root', 0, 3]] as const)
  .map(([name, user, cpu, memory], i) => ({ pid: 400 + i * 137, name, user, cpu, memory: memory * MB }))

const MESSAGES: ['info' | 'warning' | 'error' | 'debug', string][] = [
  ['info', 'Application started on port 3000'], ['info', 'GET / 200 in 12 ms'], ['info', 'GET /api/items 200 in 31 ms'],
  ['warning', 'Slow query: 1.8 s'], ['info', 'Scheduled job finished in 312 ms'], ['error', 'Upstream timed out, retrying in 5 s'],
  ['info', 'Connection restored'], ['debug', 'heartbeat'],
]
const logLine = (i: number, time: number) => ({ time, level: MESSAGES[i % 8][0], message: MESSAGES[i % 8][1] })

// Files: a path maps to its text, or to null for a folder.
const disk = new Map<string, { text: string | null; modified: number }>()
const store = (path: string, text: string | null) => disk.set(path, { text, modified: now() })
store('/', null)
for (const folder of ['/web-app', '/web-app/src', '/backups', '/website']) store(folder, null)
store('/web-app/src/index.js', "import { createServer } from 'node:http'\n\ncreateServer((request, response) => {\n  response.end('Hello')\n}).listen(3000)\n")
store('/web-app/package.json', '{\n  "name": "web-app",\n  "type": "module"\n}\n')
store('/web-app/config.toml', 'port = 3000\nlanguage = "en"\n')
store('/backups/database.sql', '-- Example backup\n')
store('/website/index.html', '<h1>Hello</h1>\n')
store('/deploy.sh', '#!/bin/sh\ngit pull\nnpm ci\n')
store('/notes.md', '# Notes\n\nThis server is simulated.\n')

const clean = (path: string) => '/' + path.split('/').filter(Boolean).join('/')
const join = (folder: string, name: string) => clean(`${folder}/${name}`)
const inside = (path: string) => [...disk.keys()].filter(k => k === path || k.startsWith(path === '/' ? '/' : path + '/'))
const list = (path: string): Entry[] => inside(path)
  .filter(k => k !== path && !k.slice(path === '/' ? 1 : path.length + 1).includes('/'))
  .map(k => { const f = disk.get(k)!; return { name: k.split('/').pop()!, directory: f.text === null, link: false, size: f.text?.length ?? 0, modified: f.modified } })
  .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))

const activity: Action[] = [
  { time: now() - 60, action: 'login', detail: '127.0.0.1', ok: true, actor: '' },
  { time: now() - 4000, action: 'service_restart', detail: 'web-app', ok: true, actor: 'my-laptop' },
]
const record = (action: string, detail = '') => { activity.unshift({ time: now(), action, detail, ok: true, actor: '' }) }
let keys: Key[] = [{ id: 1, name: 'my-laptop', control: false, created: now() - 9e5, used: now() - 4000 }]
const installed = { claude: '2.1.0', codex: '' }
let signedIn = true

// Terminals
interface Terminal extends TerminalSession { output: string; line: string; viewer?: FakeSocket }
const terminals = new Map<string, Terminal>()
const PROMPT = '\x1b[32mserverdock@demo-server\x1b[0m:\x1b[34m~\x1b[0m$ '
const say = (terminal: Terminal, text: string) => { terminal.output += text; terminal.viewer?.receive(new TextEncoder().encode(text).buffer) }
const finish = (terminal: Terminal) => { terminals.delete(terminal.id); terminal.viewer?.end(4404) }

function open(program: Program, folder: string): Terminal {
  const terminal: Terminal = { id: Math.random().toString(36).slice(2), program, folder, started: now(), output: '', line: '' }
  terminals.set(terminal.id, terminal)
  if (program === 'shell') say(terminal, `Simulated shell. Type "help".\r\n${PROMPT}`)
  else if (program === 'claude' || program === 'codex') say(terminal, `\x1b[1m${program === 'claude' ? 'Claude Code' : 'Codex'}\x1b[0m \x1b[2m(simulation, no AI is connected)\x1b[0m\r\nWorking in ${folder}\r\n\r\n> `)
  else {
    say(terminal, 'Simulated installation\r\n')
    setTimeout(() => say(terminal, 'added 1 package in 2s\r\n'), 1200)
    setTimeout(() => { installed[program === 'install-codex' ? 'codex' : 'claude'] = '1.0.0'; finish(terminal) }, 2200)
  }
  return terminal
}
function command(terminal: Terminal, line: string) {
  const [name, argument = ''] = line.trim().split(/\s+/)
  if (terminal.program !== 'shell') return say(terminal, `${line.trim() ? '\x1b[2mIn a real installation the agent would answer here.\x1b[0m\r\n\r\n' : ''}> `)
  if (name === 'exit') return finish(terminal)
  const file = disk.get(clean(argument))
  const answer = !name ? '' : name === 'help' ? 'ls, cat <file>, uptime, whoami, echo, exit'
    : name === 'ls' ? list(clean(argument)).map(e => e.directory ? `\x1b[34m${e.name}\x1b[0m` : e.name).join('  ')
      : name === 'cat' ? file?.text?.replace(/\n/g, '\r\n').trimEnd() ?? `cat: ${argument}: No such file`
        : name === 'uptime' ? 'up 23 days, load average: 0.42, 0.38, 0.31' : name === 'whoami' ? 'serverdock'
          : name === 'echo' ? line.trim().slice(5) : `${name}: not available in the simulation`
  say(terminal, (answer && answer + '\r\n') + PROMPT)
}
function type(terminal: Terminal, input: string) {
  if (terminal.program.startsWith('install')) return
  // Arrow keys and other escape sequences are ignored.
  for (const char of input.replace(/\x1b\[?[\d;]*[A-Za-z~]/g, '')) {
    if (char === '\r') { say(terminal, '\r\n'); const line = terminal.line; terminal.line = ''; command(terminal, line) }
    else if (char === '\x7f') { if (terminal.line) { terminal.line = terminal.line.slice(0, -1); say(terminal, '\b \b') } }
    else if (char === '\x04') return finish(terminal)
    else if (char >= ' ') { terminal.line += char; say(terminal, char) }
  }
}

// API
class Refused extends Error { readonly status: number; constructor(status: number, code: string) { super(code); this.status = status } }
const need = <T>(value: T | undefined | null, status = 404, code = 'not_found'): T => { if (value === undefined || value === null) throw new Refused(status, code); return value }
const fileText = (path: string) => need(disk.get(path)?.text)
function put(path: string, text: string | null) {
  if (disk.has(path)) throw new Refused(409, 'exists')
  store(path, text)
}

async function answer(method: string, url: URL, body: any): Promise<unknown> {
  const path = clean(url.searchParams.get('path') ?? '/')
  const [area, id = ''] = url.pathname.replace(/^.*\/api\//, '').split('/').map(decodeURIComponent)
  switch (`${method} ${area}`) {
    case 'GET session': return signedIn ? { state: 'signed_in', username: 'demo', terminal: true, root: '/srv/apps', max_upload_mb: 1 } : { state: 'signed_out' }
    case 'POST login': signedIn = true; return {}
    case 'POST logout': signedIn = false; return {}
    case 'POST password': record('password'); return {}
    case 'POST reboot': if (body.hostname !== 'demo-server') throw new Refused(400, 'wrong_hostname'); record('reboot'); return { ok: true, output: '' }
    case 'GET metrics': return {
      hostname: 'demo-server', system: 'Linux', cores: 2, load: [0.42, 0.38, 0.31], uptime: 1987200,
      memory: { total: 4 * GB, used: 1.86 * GB, percent: 46.5 }, swap: { total: 0, used: 0, percent: 0 },
      disk: { total: 80 * GB, used: 31.4 * GB, percent: 39.3 }, samples: samples.filter(s => s.time > Number(url.searchParams.get('since'))),
    }
    case 'GET processes': return processes
    case 'GET activity': return activity.slice(0, 100)
    case 'GET services': return { available: true, services }
    case 'POST services': {
      const target = need(services.find(s => s.name === id))
      await new Promise(done => setTimeout(done, 500))
      if (body.action === 'enable' || body.action === 'disable') target.enabled = body.action === 'enable'
      else {
        const active = body.action !== 'stop'
        Object.assign(target, { state: active ? 'active' : 'inactive', since: active ? now() : null, pid: active ? 2000 + Math.floor(Math.random() * 999) : 0, memory: active ? target.memory || 24 * MB : 0 })
      }
      record(`service_${body.action}`, id)
      return { ok: true, output: '' }
    }
    case 'GET keys': return keys
    case 'POST keys': keys = [{ id: Date.now(), name: body.name, control: body.control, created: now(), used: null }, ...keys]; record('key_create', body.name); return { key: 'sd_example_key_from_the_demo' }
    case 'DELETE keys': record('key_delete', keys.find(k => String(k.id) === id)?.name); keys = keys.filter(k => String(k.id) !== id); return {}
    case 'GET agents': return { enabled: true, npm: true, agents: (['claude', 'codex'] as const).map(a => ({ id: a, installed: Boolean(installed[a]), version: installed[a] })) }
    case 'GET terminals': return [...terminals.values()].map(({ id, program, folder, started }) => ({ id, program, folder, started }))
    case 'POST terminals': { const { id, program, folder, started } = open(body.program, body.folder); record('terminal', program); return { id, program, folder, started } }
    case 'DELETE terminals': { const terminal = terminals.get(id); if (terminal) finish(terminal); return {} }
    case 'GET files':
      if (id === 'content') return { content: fileText(path), version: String(need(disk.get(path)).modified) }
      if (need(disk.get(path)).text !== null) throw new Refused(404, 'not_found')
      return { path, entries: list(path) }
    case 'PUT files': fileText(clean(body.path)); store(clean(body.path), body.content); record('file_edit', body.path); return { version: String(disk.get(clean(body.path))!.modified) }
    case 'POST files': {
      if (id === 'upload') {
        const file = body.get('file') as File, target = join(path, file.name)
        if (disk.has(target) && url.searchParams.get('overwrite') !== 'true') throw new Refused(409, 'exists')
        store(target, await file.text()); record('file_upload', target)
        return { path: target }
      }
      const target = join(body.path, body.name)
      put(target, body.directory ? null : ''); record('file_create', target)
      return { path: target }
    }
    case 'PATCH files': {
      const from = clean(body.path), to = join(from.slice(0, from.lastIndexOf('/')), body.name)
      if (disk.has(to)) throw new Refused(409, 'exists')
      for (const key of inside(from)) { disk.set(to + key.slice(from.length), disk.get(key)!); disk.delete(key) }
      record('file_rename', `${from} → ${to}`)
      return { path: to }
    }
    case 'DELETE files': inside(path).forEach(key => disk.delete(key)); record('file_delete', path); return {}
  }
  throw new Refused(404, 'not_found')
}

const local = (address: string) => new URL(address, 'http://demo')
window.fetch = async (input, init) => {
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body
  try { return Response.json(await answer(init?.method ?? 'GET', local(String(input)), body)) } catch (error) {
    if (!(error instanceof Refused)) throw error
    return Response.json({ detail: error.message }, { status: error.status })
  }
}

class FakeSocket extends EventTarget {
  static readonly OPEN = 1
  binaryType = 'blob'
  readyState = 0
  onopen?: () => void
  onmessage?: (event: { data: unknown }) => void
  onclose?: (event: { code: number }) => void
  private timer = 0
  private terminal?: Terminal

  constructor(address: string) {
    super()
    const [kind, id] = address.split('/api/')[1].split('/')
    setTimeout(() => {
      if (this.readyState) return
      this.readyState = 1
      this.onopen?.()
      if (kind === 'logs') {
        let i = 0
        for (; i < 60; i++) this.receive(JSON.stringify(logLine(i, now() - (60 - i) * 7)))
        this.timer = window.setInterval(() => this.receive(JSON.stringify(logLine(i++, now()))), 1500)
        return
      }
      this.terminal = terminals.get(id)
      if (!this.terminal) return this.end(4404)
      this.terminal.viewer = this
      this.receive(new TextEncoder().encode(this.terminal.output).buffer)
    }, 60)
  }
  receive(data: unknown) { if (this.readyState === 1) this.onmessage?.({ data }) }
  send(message: string) { const { input } = JSON.parse(message); if (input && this.terminal) type(this.terminal, input) }
  end(code: number) { this.close(); this.onclose?.({ code }) }
  close() { this.readyState = 3; clearInterval(this.timer); if (this.terminal?.viewer === this) this.terminal.viewer = undefined }
}
window.WebSocket = FakeSocket as unknown as typeof WebSocket

// Downloads come from the simulated files too.
document.addEventListener('click', event => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href*="/api/files/download"]')
  if (!link) return
  event.preventDefault()
  const path = clean(local(link.getAttribute('href')!).searchParams.get('path') ?? '')
  const copy = document.createElement('a')
  copy.href = URL.createObjectURL(new Blob([disk.get(path)?.text ?? '']))
  copy.download = path.split('/').pop()!
  copy.click()
}, true)
