"""Settings, read once from the environment."""
import os
import re
from dataclasses import dataclass, field
from pathlib import Path

SERVICE_NAME = re.compile(r'[A-Za-z0-9_][A-Za-z0-9@_.\-]*')
REPO_ROOT = Path(__file__).resolve().parents[2]


def _flag(name: str) -> bool:
    return os.getenv(name, '').strip().lower() in {'1', 'true', 'yes', 'on'}


@dataclass
class Settings:
    database_path: Path = Path('/var/lib/serverdock/serverdock.db')
    managed_root: Path = Path('/srv/serverdock')
    static_dir: Path = REPO_ROOT / 'frontend' / 'dist'
    services: list[str] = field(default_factory=list)
    enable_terminal: bool = False
    max_upload_mb: int = 512

    def __post_init__(self):
        self.managed_root = Path(self.managed_root).resolve()
        for name in self.services:
            if not SERVICE_NAME.fullmatch(name):
                raise ValueError(f'Invalid name in ALLOWED_SYSTEMD_SERVICES: {name!r}')

    @classmethod
    def from_env(cls) -> 'Settings':
        services = [s.strip().removesuffix('.service') for s in os.getenv('ALLOWED_SYSTEMD_SERVICES', '').split(',')]
        return cls(
            database_path=Path(os.getenv('DATABASE_PATH', '/var/lib/serverdock/serverdock.db')),
            managed_root=Path(os.getenv('MANAGED_ROOT', '/srv/serverdock')),
            static_dir=Path(os.getenv('STATIC_DIR') or REPO_ROOT / 'frontend' / 'dist'),
            services=list(dict.fromkeys(s for s in services if s)),
            enable_terminal=_flag('ENABLE_TERMINAL'),
            max_upload_mb=int(os.getenv('MAX_UPLOAD_MB', '512')),
        )
