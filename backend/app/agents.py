"""Coding agents that run on this server: Claude Code and Codex."""
import asyncio
import os
import re
import shutil
from pathlib import Path

PACKAGES = {'claude': '@anthropic-ai/claude-code', 'codex': '@openai/codex'}
PREFIX = Path.home() / '.local'

_versions: dict[tuple, str] = {}


def search_path() -> str:
    return f"{PREFIX / 'bin'}{os.pathsep}{os.environ.get('PATH', os.defpath)}"


def find(name: str) -> str | None:
    return shutil.which(name, path=search_path())


def install_command(agent: str) -> list[str] | None:
    npm = find('npm')
    return [npm, 'install', '--global', '--prefix', str(PREFIX), f'{PACKAGES[agent]}@latest'] if npm else None


async def _version(path: str) -> str:
    key = (path, os.stat(path).st_mtime_ns)
    if key not in _versions:
        process = await asyncio.create_subprocess_exec(
            path, '--version', stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL, env={**os.environ, 'PATH': search_path()})
        try:
            out, _ = await asyncio.wait_for(process.communicate(), 15)
        except asyncio.TimeoutError:
            process.kill()
            await process.wait()
            return ''
        found = re.search(rb'\d+\.\d+\.\d+', out)
        _versions[key] = found.group().decode() if found else ''
    return _versions[key]


async def status() -> dict:
    async def one(agent: str) -> dict:
        path = find(agent)
        return {'id': agent, 'installed': path is not None, 'version': await _version(path) if path else ''}
    return {'agents': await asyncio.gather(*map(one, PACKAGES)), 'npm': find('npm') is not None}
