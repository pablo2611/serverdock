"""File operations, confined to one directory tree."""
import os
import shutil
import tempfile
from pathlib import Path
from typing import BinaryIO

EDIT_LIMIT = 1024 * 1024


class FileError(Exception):
    def __init__(self, status: int, code: str):
        super().__init__(code)
        self.status, self.code = status, code


class Files:
    def __init__(self, root: Path, max_upload: int):
        self.root, self.max_upload = root, max_upload

    def resolve(self, path: str) -> Path:
        """Follows symlinks, then refuses anything that ends up outside the root."""
        if '\0' in path:
            raise FileError(400, 'invalid_path')
        target = (self.root / path.replace('\\', '/').lstrip('/')).resolve()
        if not target.is_relative_to(self.root):
            raise FileError(403, 'outside_root')
        return target

    def entry(self, path: str) -> Path:
        """An entry itself: a symlink is not followed, so removing one never touches its target."""
        parent, _, name = path.replace('\\', '/').rstrip('/').rpartition('/')
        target = self.resolve(parent) / valid_name(name)
        if not os.path.lexists(target):
            raise FileError(404, 'not_found')
        return target

    def _directory(self, path: str) -> Path:
        target = self.resolve(path)
        if not target.is_dir():
            raise FileError(404, 'not_found')
        return target

    def file(self, path: str) -> Path:
        target = self.resolve(path)
        if not target.is_file():
            raise FileError(404, 'not_found')
        return target

    def relative(self, target: Path) -> str:
        return '/' + target.relative_to(self.root).as_posix().removeprefix('.')

    def list(self, path: str) -> dict:
        folder, entries = self._directory(path), []
        for item in folder.iterdir():
            try:
                info, link = item.lstat(), item.is_symlink()
                directory = item.is_dir()
            except OSError:
                continue  # removed while listing, or unreadable
            entries.append({'name': item.name, 'directory': directory, 'link': link,
                            'size': info.st_size, 'modified': info.st_mtime})
        entries.sort(key=lambda e: (not e['directory'], e['name'].lower()))
        return {'path': self.relative(folder), 'entries': entries}

    def read(self, path: str) -> dict:
        target = self.file(path)
        if target.stat().st_size > EDIT_LIMIT:
            raise FileError(413, 'too_large_to_edit')
        modified = target.stat().st_mtime_ns
        try:
            text = target.read_bytes().decode('utf-8')
        except UnicodeDecodeError:
            raise FileError(415, 'not_text')
        if '\0' in text:
            raise FileError(415, 'not_text')
        return {'content': text, 'version': str(modified)}

    def write(self, path: str, content: str, version: str) -> dict:
        """Refuses to overwrite a file that changed after it was opened."""
        target, data = self.file(path), content.encode('utf-8')
        if len(data) > EDIT_LIMIT:
            raise FileError(413, 'too_large_to_edit')
        if str(target.stat().st_mtime_ns) != version:
            raise FileError(409, 'changed_on_disk')
        target.write_bytes(data)
        return {'version': str(target.stat().st_mtime_ns)}

    def create(self, path: str, name: str, directory: bool) -> str:
        target = self._directory(path) / valid_name(name)
        try:
            target.mkdir() if directory else target.touch(exist_ok=False)
        except FileExistsError:
            raise FileError(409, 'exists')
        return self.relative(target)

    def rename(self, path: str, name: str) -> str:
        source = self.entry(path)
        target = source.with_name(valid_name(name))
        if os.path.lexists(target):
            raise FileError(409, 'exists')
        source.rename(target)
        return self.relative(target)

    def delete(self, path: str) -> None:
        target = self.entry(path)
        if target.is_dir() and not target.is_symlink():
            shutil.rmtree(target)
        else:
            target.unlink()

    def upload(self, path: str, name: str, source: BinaryIO, overwrite: bool) -> str:
        folder = self._directory(path)
        target = folder / valid_name(name)
        if target.is_dir() or (os.path.lexists(target) and not overwrite):
            raise FileError(409, 'exists')
        # Written beside the target and moved into place, so a failed upload leaves the old file intact.
        handle, temporary = tempfile.mkstemp(dir=folder, prefix='.upload-')
        try:
            with os.fdopen(handle, 'wb') as out:
                while chunk := source.read(1024 * 1024):
                    if out.tell() + len(chunk) > self.max_upload:
                        raise FileError(413, 'upload_too_large')
                    out.write(chunk)
            os.chmod(temporary, target.stat().st_mode & 0o777 if target.exists() else 0o644)
            os.replace(temporary, target)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise
        return self.relative(target)


def valid_name(name: str) -> str:
    name = name.strip()
    if name in {'', '.', '..'} or any(c in name for c in '/\\\0') or len(name.encode()) > 255:
        raise FileError(400, 'invalid_name')
    if os.name == 'nt' and ':' in name:
        raise FileError(400, 'invalid_name')
    return name
