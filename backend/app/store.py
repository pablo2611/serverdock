"""SQLite persistence: the single administrator, sessions, API keys and the activity log."""
import hashlib
import hmac
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

SESSION_SECONDS = 8 * 3600
ACTIVITY_LIMIT = 5000

SCHEMA = '''
CREATE TABLE IF NOT EXISTS admin (
    id INTEGER PRIMARY KEY CHECK (id = 1), username TEXT NOT NULL, password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, created REAL NOT NULL, expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY, time REAL NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL, ok INTEGER NOT NULL,
    actor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS keys (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, control INTEGER NOT NULL,
    created REAL NOT NULL, used REAL);
'''


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f'{salt.hex()}${_scrypt(password, salt).hex()}'


def verify_password(password: str, stored: str) -> bool:
    salt, digest = stored.split('$')
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)), bytes.fromhex(digest))


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024 * 1024)


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Store:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._db() as db:
            db.executescript(SCHEMA)
        # Checked on unknown usernames too, so response time does not reveal which names exist.
        self._dummy = hash_password(secrets.token_hex(16))

    @contextmanager
    def _db(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    # Administrator
    def has_admin(self) -> bool:
        with self._db() as db:
            return db.execute('SELECT 1 FROM admin').fetchone() is not None

    def username(self) -> str:
        with self._db() as db:
            return db.execute('SELECT username FROM admin').fetchone()['username']

    def create_admin(self, username: str, password: str) -> bool:
        """False when an administrator already exists. The primary key settles simultaneous attempts."""
        try:
            with self._db() as db:
                db.execute('INSERT INTO admin VALUES (1, ?, ?)', (username, hash_password(password)))
            return True
        except sqlite3.IntegrityError:
            return False

    def check_login(self, username: str, password: str) -> bool:
        with self._db() as db:
            row = db.execute('SELECT username, password FROM admin').fetchone()
        known = row is not None and hmac.compare_digest(row['username'].encode(), username.encode())
        return verify_password(password, row['password'] if known else self._dummy) and known

    def change_password(self, password: str) -> None:
        """Changes the password and signs every session out."""
        with self._db() as db:
            db.execute('UPDATE admin SET password = ?', (hash_password(password),))
            db.execute('DELETE FROM sessions')

    # Sessions: only a hash of each token is stored
    def open_session(self) -> str:
        token, now = secrets.token_urlsafe(32), time.time()
        with self._db() as db:
            db.execute('DELETE FROM sessions WHERE expires < ?', (now,))
            db.execute('INSERT INTO sessions VALUES (?, ?, ?)', (_digest(token), now, now + SESSION_SECONDS))
        return token

    def valid_session(self, token: str | None) -> bool:
        if not token:
            return False
        with self._db() as db:
            return db.execute('SELECT 1 FROM sessions WHERE token_hash = ? AND expires > ?',
                              (_digest(token), time.time())).fetchone() is not None

    def close_session(self, token: str | None) -> None:
        with self._db() as db:
            db.execute('DELETE FROM sessions WHERE token_hash = ?', (_digest(token or ''),))

    # API keys, also stored only as hashes
    def create_key(self, name: str, control: bool) -> str:
        token = 'sd_' + secrets.token_urlsafe(32)
        with self._db() as db:
            db.execute('INSERT INTO keys(name, token_hash, control, created) VALUES (?, ?, ?, ?)',
                       (name, _digest(token), int(control), time.time()))
        return token

    def find_key(self, token: str) -> dict | None:
        now = time.time()
        with self._db() as db:
            row = db.execute('SELECT id, name, control, used FROM keys WHERE token_hash = ?', (_digest(token),)).fetchone()
            if row and (row['used'] or 0) < now - 60:
                db.execute('UPDATE keys SET used = ? WHERE id = ?', (now, row['id']))
        return {'name': row['name'], 'control': bool(row['control'])} if row else None

    def keys(self) -> list[dict]:
        with self._db() as db:
            rows = db.execute('SELECT id, name, control, created, used FROM keys ORDER BY id DESC')
            return [{**dict(r), 'control': bool(r['control'])} for r in rows]

    def delete_key(self, id: int) -> str | None:
        with self._db() as db:
            row = db.execute('DELETE FROM keys WHERE id = ? RETURNING name', (id,)).fetchone()
        return row['name'] if row else None

    # Activity
    def record(self, action: str, detail: str = '', ok: bool = True, actor: str = '') -> None:
        with self._db() as db:
            row = db.execute('INSERT INTO activity(time, action, detail, ok, actor) VALUES (?, ?, ?, ?, ?)',
                             (time.time(), action, detail, int(ok), actor))
            db.execute('DELETE FROM activity WHERE id <= ?', (row.lastrowid - ACTIVITY_LIMIT,))

    def activity(self, limit: int) -> list[dict]:
        with self._db() as db:
            rows = db.execute('SELECT time, action, detail, ok, actor FROM activity ORDER BY id DESC LIMIT ?', (limit,))
            return [{**dict(r), 'ok': bool(r['ok'])} for r in rows]
