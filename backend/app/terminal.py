"""Interactive programs on pseudo-terminals. They outlive the browser tab, so an agent
keeps working after the page is closed. Linux only, off unless ENABLE_TERMINAL is set."""
import asyncio
import json
import os
import secrets
import signal
import struct
import time
from dataclasses import dataclass, field

try:
    import fcntl
    import pty
    import termios
except ImportError:  # Windows
    pty = None

SUPPORTED = pty is not None
KEEP = ('HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TZ')
HISTORY = 512 * 1024
MAX_SESSIONS = 12


def shell() -> str:
    for candidate in (os.environ.get('SHELL', ''), '/bin/bash', '/bin/sh'):
        if os.access(candidate, os.X_OK) and not candidate.endswith(('nologin', 'false')):
            return candidate
    return '/bin/sh'


def environment(path: str) -> dict[str, str]:
    env = {k: os.environ[k] for k in KEEP if k in os.environ}
    return {'LANG': 'C.UTF-8'} | env | {
        'PATH': path, 'SHELL': shell(), 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor'}


@dataclass(eq=False)
class Session:
    program: str
    folder: str
    pid: int
    fd: int
    id: str = field(default_factory=lambda: secrets.token_urlsafe(8))
    started: float = field(default_factory=time.time)
    history: bytearray = field(default_factory=bytearray)
    viewers: set[asyncio.Queue] = field(default_factory=set)
    writing: asyncio.Lock = field(default_factory=asyncio.Lock)
    open: bool = True

    def info(self) -> dict:
        return {'id': self.id, 'program': self.program, 'folder': self.folder, 'started': self.started}

    def resize(self, cols: int, rows: int) -> None:
        if self.open:
            fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))

    async def write(self, data: bytes) -> None:
        async with self.writing:
            while data and self.open:
                try:
                    data = data[os.write(self.fd, data):]
                except BlockingIOError:
                    await asyncio.sleep(0.02)
                except OSError:
                    return


class Terminals:
    def __init__(self):
        self.sessions: dict[str, Session] = {}
        self._reaping: set[asyncio.Task] = set()

    def infos(self) -> list[dict]:
        return [s.info() for s in self.sessions.values()]

    def start(self, program: str, command: list[str], cwd: str, folder: str, env: dict[str, str]) -> Session:
        pid, fd = pty.fork()
        if pid == 0:
            try:
                os.chdir(cwd)
                os.execve(command[0], command, env)
            finally:
                os._exit(127)
        os.set_blocking(fd, False)
        session = Session(program, folder, pid, fd)
        session.resize(100, 30)
        self.sessions[session.id] = session
        asyncio.get_running_loop().add_reader(fd, self._read, session)
        return session

    def _read(self, session: Session) -> None:
        try:
            data = os.read(session.fd, 65536)
        except BlockingIOError:
            return
        except OSError:  # the program exited
            data = b''
        if not data:
            return self.close(session.id)
        session.history += data
        del session.history[:-HISTORY]
        for viewer in list(session.viewers):
            try:
                viewer.put_nowait(data)
            except asyncio.QueueFull:  # too slow: drop it, the browser reconnects and gets the history
                session.viewers.discard(viewer)
                while not viewer.empty():
                    viewer.get_nowait()
                viewer.put_nowait(None)

    def close(self, id: str) -> None:
        session = self.sessions.pop(id, None)
        if not session:
            return
        session.open = False
        asyncio.get_running_loop().remove_reader(session.fd)
        os.close(session.fd)
        for viewer in session.viewers:
            if viewer.full():
                viewer.get_nowait()
            viewer.put_nowait(None)
        task = asyncio.create_task(asyncio.to_thread(_reap, session.pid))
        self._reaping.add(task)
        task.add_done_callback(self._reaping.discard)

    async def shutdown(self) -> None:
        for id in list(self.sessions):
            self.close(id)
        await asyncio.gather(*self._reaping)

    async def view(self, socket, session: Session) -> None:
        """Connects a browser until it leaves or the program ends."""
        viewer: asyncio.Queue = asyncio.Queue(256)
        history = bytes(session.history)
        session.viewers.add(viewer)

        async def output():
            if history:
                await socket.send_bytes(history)
            while (data := await viewer.get()) is not None:
                await socket.send_bytes(data)

        async def input():
            while True:
                message = json.loads(await socket.receive_text())
                if 'size' in message:
                    session.resize(*(max(2, min(int(n), 1000)) for n in message['size']))
                if data := str(message.get('input', '')).encode():
                    await session.write(data)

        try:
            await first(output(), input())
        finally:
            session.viewers.discard(viewer)


async def first(*work) -> None:
    """Runs everything until one finishes, then cancels the rest."""
    tasks = [asyncio.create_task(w) for w in work]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


def _reap(pid: int) -> None:
    for sent in (signal.SIGHUP, signal.SIGKILL):
        try:
            os.killpg(pid, sent)
        except ProcessLookupError:
            pass
        for _ in range(20):
            if os.waitpid(pid, os.WNOHANG)[0]:
                return
            time.sleep(0.1)
