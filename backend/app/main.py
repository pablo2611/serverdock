"""ServerDock: serves the panel and its API from the VPS it manages."""
import asyncio
import contextlib
import logging
import secrets
import time
from collections import defaultdict, deque
from contextvars import ContextVar
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request, Response, UploadFile, WebSocket
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.routing import Route

from . import agents, host, services, terminal
from .mcp_server import Bridge
from .config import Settings
from .files import FileError, Files
from .store import SESSION_SECONDS, Store

COOKIE = 'serverdock_session'
MAX_FAILURES, FAILURE_WINDOW = 5, 15 * 60
SECURITY_HEADERS = {
    # xterm.js positions its cells with inline styles
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                               "font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; "
                               "frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
}
log = logging.getLogger('uvicorn.error')
# Name of the API key making the current request; empty for the administrator in the panel.
actor: ContextVar[str] = ContextVar('actor', default='')


class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(max_length=256)


class Setup(Credentials):
    code: str = Field(max_length=64)
    password: str = Field(min_length=12, max_length=256)


class PasswordChange(BaseModel):
    current: str = Field(max_length=256)
    password: str = Field(min_length=12, max_length=256)


class NewEntry(BaseModel):
    path: str
    name: str
    directory: bool


class Rename(BaseModel):
    path: str
    name: str


class FileContent(BaseModel):
    path: str
    content: str
    version: str


class ServiceAction(BaseModel):
    action: str


class NewKey(BaseModel):
    name: str = Field(min_length=1, max_length=60, pattern=r'\S')
    control: bool = False


class NewTerminal(BaseModel):
    program: Literal['shell', 'claude', 'codex', 'install-claude', 'install-codex']
    folder: str = '/'


class Reboot(BaseModel):
    hostname: str


class Throttle:
    """Limits failed sign-ins per client address."""

    def __init__(self):
        self.failures: dict[str, deque] = defaultdict(deque)

    def check(self, client: str) -> None:
        recent = self.failures[client]
        while recent and recent[0] < time.monotonic() - FAILURE_WINDOW:
            recent.popleft()
        if not recent:
            del self.failures[client]
        elif len(recent) >= MAX_FAILURES:
            raise HTTPException(429, 'too_many_attempts')

    def fail(self, client: str) -> None:
        self.failures[client].append(time.monotonic())


def same_origin(connection) -> bool:
    origin = connection.headers.get('origin')
    return origin is None or urlsplit(origin).netloc == connection.headers.get('host')


def create_app(settings: Settings) -> FastAPI:
    store, throttle, sampler = Store(settings.database_path), Throttle(), host.Sampler()
    settings.managed_root.mkdir(parents=True, exist_ok=True)
    files = Files(settings.managed_root, settings.max_upload_mb * 1024 * 1024)
    setup_code = None if store.has_admin() else secrets.token_urlsafe(12)
    terminal_enabled = settings.enable_terminal and terminal.SUPPORTED
    terminals = terminal.Terminals()

    def record(action: str, detail: str = '', ok: bool = True) -> None:
        store.record(action, detail, ok, actor.get())

    bridge = Bridge(settings, store, files, sampler, record, actor)

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        if setup_code:
            log.warning('ServerDock has no administrator yet. Setup code: %s', setup_code)
        task = asyncio.create_task(sampler.run())
        async with bridge.run():
            yield
        task.cancel()
        await terminals.shutdown()

    app = FastAPI(title='ServerDock', lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.setup_code = setup_code

    @app.middleware('http')
    async def protect(request: Request, call_next):
        if request.method not in {'GET', 'HEAD'} and not same_origin(request):
            response = JSONResponse({'detail': 'wrong_origin'}, 403)
        else:
            response = await call_next(request)
        response.headers.update(SECURITY_HEADERS)
        if request.url.path.startswith(('/api/', '/mcp')):
            response.headers['Cache-Control'] = 'no-store'
        return response

    @app.exception_handler(FileError)
    async def file_error(_: Request, error: FileError):
        return JSONResponse({'detail': error.code}, error.status)

    @app.exception_handler(PermissionError)
    async def permission_error(_: Request, __: PermissionError):
        return JSONResponse({'detail': 'permission_denied'}, 403)

    # Async so that `actor` is set in the context the endpoint runs in.
    async def signed_in(request: Request) -> None:
        if not store.valid_session(request.cookies.get(COOKIE)):
            raise HTTPException(401, 'signed_out')

    async def signed_in_or_key(request: Request) -> None:
        scheme, _, token = request.headers.get('authorization', '').partition(' ')
        if scheme.lower() != 'bearer':
            return await signed_in(request)
        key = store.find_key(token.strip())
        if not key:
            raise HTTPException(401, 'invalid_key')
        if request.method != 'GET' and not key['control']:
            raise HTTPException(403, 'read_only_key')
        actor.set(key['name'])

    def set_session(request: Request, response: Response) -> None:
        response.set_cookie(COOKIE, store.open_session(), max_age=SESSION_SECONDS, httponly=True,
                            samesite='strict', secure=request.url.scheme == 'https')

    def client(request: Request) -> str:
        return request.client.host if request.client else 'unknown'

    public = APIRouter(prefix='/api')
    private = APIRouter(prefix='/api', dependencies=[Depends(signed_in_or_key)])
    # Never reachable with an API key.
    panel = APIRouter(prefix='/api', dependencies=[Depends(signed_in)])

    @public.get('/health')
    def health():
        return {'status': 'ok'}

    @public.get('/session')
    def session(request: Request):
        if not store.has_admin():
            return {'state': 'setup'}
        if not store.valid_session(request.cookies.get(COOKIE)):
            return {'state': 'signed_out'}
        return {'state': 'signed_in', 'username': store.username(), 'terminal': terminal_enabled,
                'root': str(settings.managed_root), 'max_upload_mb': settings.max_upload_mb}

    @public.post('/setup')
    def setup(data: Setup, request: Request, response: Response):
        throttle.check(client(request))
        if store.has_admin():
            raise HTTPException(409, 'already_set_up')
        if not setup_code or not secrets.compare_digest(data.code.strip().encode(), setup_code.encode()):
            throttle.fail(client(request))
            raise HTTPException(403, 'wrong_code')
        if not store.create_admin(data.username.strip(), data.password):
            raise HTTPException(409, 'already_set_up')
        store.record('setup', data.username.strip())
        set_session(request, response)
        return {'ok': True}

    @public.post('/login')
    def login(data: Credentials, request: Request, response: Response):
        throttle.check(client(request))
        if not store.check_login(data.username.strip(), data.password):
            throttle.fail(client(request))
            store.record('login', client(request), ok=False)
            raise HTTPException(401, 'wrong_credentials')
        store.record('login', client(request))
        set_session(request, response)
        return {'ok': True}

    @public.post('/logout')
    def logout(request: Request, response: Response):
        store.close_session(request.cookies.get(COOKIE))
        response.delete_cookie(COOKIE)
        return {'ok': True}

    @panel.post('/password')
    def password(data: PasswordChange, request: Request, response: Response):
        throttle.check(client(request))
        if not store.check_login(store.username(), data.current):
            throttle.fail(client(request))
            raise HTTPException(403, 'wrong_password')
        store.change_password(data.password)
        store.record('password')
        set_session(request, response)
        return {'ok': True}

    @panel.get('/keys')
    def list_keys():
        return store.keys()

    @panel.post('/keys')
    def create_key(data: NewKey):
        token = store.create_key(data.name.strip(), data.control)
        record('key_create', data.name.strip())
        return {'key': token}

    @panel.delete('/keys/{id}')
    def delete_key(id: int):
        if (name := store.delete_key(id)) is None:
            raise HTTPException(404, 'key_not_found')
        record('key_delete', name)
        return {'ok': True}

    @panel.post('/reboot')
    async def reboot(data: Reboot):
        if not services.available():
            raise HTTPException(501, 'no_systemd')
        if data.hostname.strip() != host.snapshot(settings.managed_root)['hostname']:
            raise HTTPException(400, 'wrong_hostname')
        ok, output = await services.reboot()
        record('reboot', '', ok)
        return {'ok': ok, 'output': output}

    # Agents and terminals
    @panel.get('/agents')
    async def list_agents():
        return {**await agents.status(), 'enabled': terminal_enabled}

    @panel.get('/terminals')
    async def list_terminals():
        return terminals.infos()

    @panel.post('/terminals')
    async def open_terminal(data: NewTerminal):
        if not terminal_enabled:
            raise HTTPException(403, 'terminal_off')
        if len(terminals.sessions) >= terminal.MAX_SESSIONS:
            raise HTTPException(409, 'too_many_terminals')
        cwd = files.resolve(data.folder)
        if not cwd.is_dir():
            raise FileError(404, 'not_found')
        if data.program == 'shell':
            command = [terminal.shell()]
        elif data.program.startswith('install-'):
            command = agents.install_command(data.program.removeprefix('install-'))
        else:
            command = [path] if (path := agents.find(data.program)) else None
        if not command:
            raise HTTPException(409, 'not_installed')
        session = terminals.start(data.program, command, str(cwd), files.relative(cwd),
                                  terminal.environment(agents.search_path()))
        record('terminal', data.program)
        return session.info()

    @panel.delete('/terminals/{id}')
    async def close_terminal(id: str):
        terminals.close(id)
        return {'ok': True}

    @private.get('/activity')
    def activity(limit: int = Query(100, ge=1, le=500)):
        return store.activity(limit)

    @private.get('/metrics')
    def metrics(since: float = 0):
        return {**host.snapshot(settings.managed_root),
                'samples': [s for s in list(sampler.samples) if s['time'] > since]}

    @private.get('/processes')
    def processes():
        return host.processes()

    # Files
    @private.get('/files')
    def list_files(path: str = '/'):
        return files.list(path)

    @private.get('/files/content')
    def read_file(path: str):
        return files.read(path)

    @private.put('/files/content')
    def write_file(data: FileContent):
        result = files.write(data.path, data.content, data.version)
        record('file_edit', data.path)
        return result

    @private.get('/files/download')
    def download(path: str):
        target = files.file(path)
        return FileResponse(target, filename=target.name, media_type='application/octet-stream')

    @private.post('/files/upload')
    def upload(file: UploadFile, path: str = '/', overwrite: bool = False):
        target = files.upload(path, file.filename or '', file.file, overwrite)
        record('file_upload', target)
        return {'path': target}

    @private.post('/files')
    def create(data: NewEntry):
        target = files.create(data.path, data.name, data.directory)
        record('file_create', target)
        return {'path': target}

    @private.patch('/files')
    def rename(data: Rename):
        target = files.rename(data.path, data.name)
        record('file_rename', f'{data.path} → {target}')
        return {'path': target}

    @private.delete('/files')
    def delete(path: str):
        files.delete(path)
        record('file_delete', path)
        return {'ok': True}

    # Services
    def allowed(name: str) -> None:
        if name not in settings.services:
            raise HTTPException(403, 'service_not_allowed')
        if not services.available():
            raise HTTPException(501, 'no_systemd')

    @private.get('/services')
    async def list_services():
        if not services.available():
            return {'available': False, 'services': []}
        return {'available': True, 'services': await asyncio.gather(*map(services.status, settings.services))}

    @private.post('/services/{name}')
    async def service_action(name: str, data: ServiceAction):
        allowed(name)
        if data.action not in services.ACTIONS:
            raise HTTPException(400, 'invalid_action')
        ok, output = await services.act(name, data.action)
        record(f'service_{data.action}', name, ok)
        return {'ok': ok, 'output': output, 'service': await services.status(name)}

    @private.get('/services/{name}/logs')
    async def recent_logs(name: str, lines: int = Query(100, ge=1, le=1000)):
        allowed(name)
        return await services.recent(name, lines)

    # WebSockets
    async def accept(socket: WebSocket) -> bool:
        if not same_origin(socket) or not store.valid_session(socket.cookies.get(COOKIE)):
            await socket.close(4401)
            return False
        await socket.accept()
        return True

    async def until_signed_out(socket: WebSocket) -> None:
        while store.valid_session(socket.cookies.get(COOKIE)):
            await asyncio.sleep(10)

    @app.websocket('/api/logs/{name}')
    async def logs(socket: WebSocket, name: str):
        if not await accept(socket):
            return
        if name not in settings.services or not services.available():
            return await socket.close(4403)

        async def send():
            async for entry in services.follow(name):
                await socket.send_json(entry)

        async def closed():
            while (await socket.receive())['type'] != 'websocket.disconnect':
                pass

        await terminal.first(send(), closed(), until_signed_out(socket))
        with contextlib.suppress(RuntimeError):
            await socket.close()

    @app.websocket('/api/terminals/{id}')
    async def view_terminal(socket: WebSocket, id: str):
        if not await accept(socket):
            return
        if session := terminals.sessions.get(id):
            await terminal.first(terminals.view(socket, session), until_signed_out(socket))
        with contextlib.suppress(RuntimeError):
            await socket.close(1000 if id in terminals.sessions else 4404)

    app.include_router(public)
    app.include_router(private)
    app.include_router(panel)
    app.router.routes.append(Route('/mcp', bridge))
    if settings.static_dir.is_dir():
        app.mount('/', StaticFiles(directory=settings.static_dir, html=True))
    return app


def app() -> FastAPI:
    """Entry point: uvicorn --factory app.main:app"""
    return create_app(Settings.from_env())
