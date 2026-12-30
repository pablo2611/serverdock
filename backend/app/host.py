"""Metrics for the machine this process runs on."""
import asyncio
import platform
import socket
import time
from collections import deque

import psutil

INTERVAL = 2
HISTORY = 300  # ten minutes

_cores = psutil.cpu_count() or 1


class Sampler:
    """Samples in the background so charts already have history when the panel is opened."""

    def __init__(self):
        self.samples: deque[dict] = deque(maxlen=HISTORY)
        self._last: tuple | None = None
        psutil.cpu_percent()

    def sample(self) -> None:
        net, now = psutil.net_io_counters(), time.monotonic()
        rx = tx = 0.0
        if net and self._last:
            then, old_rx, old_tx = self._last
            elapsed = max(now - then, 0.001)
            rx, tx = max(net.bytes_recv - old_rx, 0) / elapsed, max(net.bytes_sent - old_tx, 0) / elapsed
        if net:
            self._last = (now, net.bytes_recv, net.bytes_sent)
        self.samples.append({'time': time.time(), 'cpu': psutil.cpu_percent(),
                             'memory': psutil.virtual_memory().percent, 'rx': rx, 'tx': tx})

    async def run(self) -> None:
        while True:
            self.sample()
            await asyncio.sleep(INTERVAL)


def snapshot(root) -> dict:
    memory, swap, disk = psutil.virtual_memory(), psutil.swap_memory(), psutil.disk_usage(str(root))
    return {
        'hostname': socket.gethostname(),
        'system': _system_name(),
        'cores': _cores,
        'load': list(psutil.getloadavg()),
        'uptime': time.time() - psutil.boot_time(),
        'memory': {'total': memory.total, 'used': memory.total - memory.available, 'percent': memory.percent},
        'swap': {'total': swap.total, 'used': swap.used, 'percent': swap.percent},
        'disk': {'total': disk.total, 'used': disk.used, 'percent': disk.percent},
    }


def _system_name() -> str:
    try:
        return platform.freedesktop_os_release()['PRETTY_NAME']
    except (OSError, KeyError, AttributeError):
        return f'{platform.system()} {platform.release()}'


def processes(limit: int = 8) -> list[dict]:
    rows = []
    for p in psutil.process_iter(['pid', 'name', 'cpu_percent', 'memory_info']):
        info = p.info
        if info['pid'] and info['name']:
            rows.append((round((info['cpu_percent'] or 0) / _cores, 1),
                         info['memory_info'].rss if info['memory_info'] else 0, p))
    rows.sort(key=lambda row: row[:2], reverse=True)
    return [{'pid': p.pid, 'name': p.info['name'], 'user': _owner(p), 'cpu': cpu, 'memory': memory}
            for cpu, memory, p in rows[:limit]]


def _owner(process: psutil.Process) -> str:
    try:
        return process.username()
    except psutil.Error:
        return ''
