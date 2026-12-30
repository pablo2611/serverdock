"""systemd services, limited to the names in ALLOWED_SYSTEMD_SERVICES."""
import asyncio
import json
import os
import shutil
import time

ACTIONS = ('start', 'stop', 'restart', 'enable', 'disable')
PROPERTIES = 'LoadState,Description,ActiveState,SubState,MainPID,MemoryCurrent,ActiveEnterTimestampMonotonic,UnitFileState'
LEVELS = ('error', 'error', 'error', 'error', 'warning', 'info', 'info', 'debug')


def available() -> bool:
    return shutil.which('systemctl') is not None and shutil.which('journalctl') is not None


async def _run(*command: str, timeout: float) -> tuple[int, str]:
    process = await asyncio.create_subprocess_exec(
        *command, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
    try:
        out, _ = await asyncio.wait_for(process.communicate(), timeout)
    except asyncio.TimeoutError:
        process.kill()
        await process.wait()
        return 124, 'Timed out'
    return process.returncode, out.decode(errors='replace').strip()


def parse_status(name: str, output: str) -> dict:
    values = dict(line.split('=', 1) for line in output.splitlines() if '=' in line)
    number = lambda key: int(values[key]) if values.get(key, '').isdigit() else 0
    memory, entered = number('MemoryCurrent'), number('ActiveEnterTimestampMonotonic')
    active = values.get('ActiveState', 'unknown')
    return {
        'name': name,
        'installed': values.get('LoadState') == 'loaded',
        'description': values.get('Description', ''),
        'state': active,
        'detail': values.get('SubState', ''),
        'pid': number('MainPID'),
        # systemd reports 2^64-1 when memory accounting is off
        'memory': memory if memory < 2**63 else 0,
        'since': time.time() - time.monotonic() + entered / 1e6 if active == 'active' and entered else None,
        'enabled': values.get('UnitFileState') in {'enabled', 'enabled-runtime'},
    }


async def status(name: str) -> dict:
    _, out = await _run('systemctl', 'show', f'{name}.service', f'--property={PROPERTIES}', timeout=10)
    return parse_status(name, out)


async def act(name: str, action: str) -> tuple[bool, str]:
    return await _systemctl(action, f'{name}.service')


async def reboot() -> tuple[bool, str]:
    return await _systemctl('reboot')


async def _systemctl(*arguments: str) -> tuple[bool, str]:
    command = [shutil.which('systemctl'), *arguments]
    if os.geteuid() != 0:
        command = ['sudo', '-n', *command]
    code, out = await _run(*command, timeout=90)
    return code == 0, out


async def recent(name: str, lines: int) -> list[dict]:
    _, out = await _run('journalctl', '-u', f'{name}.service', '-o', 'json', '-n', str(lines), '--no-pager', timeout=20)
    return [entry for line in out.splitlines() if (entry := parse_log(line.encode()))]


def parse_log(line: bytes) -> dict | None:
    try:
        entry = json.loads(line)
        message = entry.get('MESSAGE')
        if isinstance(message, list):  # journald sends non-UTF-8 messages as byte arrays
            message = bytes(message).decode(errors='replace')
        return {'time': int(entry['__REALTIME_TIMESTAMP']) / 1e6,
                'level': LEVELS[int(entry.get('PRIORITY', 6))], 'message': message or ''}
    except (ValueError, KeyError, IndexError, TypeError):
        return None


async def follow(name: str, lines: int = 300):
    """Yields recent log entries, then new ones as they are written."""
    process = await asyncio.create_subprocess_exec(
        'journalctl', '-u', f'{name}.service', '-o', 'json', '-n', str(lines), '-f',
        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        limit=4 * 1024 * 1024)
    try:
        while line := await process.stdout.readline():
            if entry := parse_log(line):
                yield entry
    finally:
        if process.returncode is None:
            process.kill()
        await process.wait()
