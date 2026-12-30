#!/usr/bin/env bash
# Installs or updates ServerDock on a Linux server with systemd.
# Settings from a previous run are kept unless a flag changes them.
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

APP=/opt/serverdock
DATA=/var/lib/serverdock
ENV_FILE=/etc/serverdock.env
SUDOERS=/etc/sudoers.d/serverdock
UNIT=/etc/systemd/system/serverdock.service
SOURCE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

usage() {
  cat <<TEXT
Usage: sudo ./install.sh [options]

  --services a,b     systemd services the panel can see and control
  --root /path       folder shown in Files (default /srv/serverdock)
  --terminal on|off  browser console, Claude Code and Codex (default off)
  --port 8787        local port
  --uninstall        remove ServerDock, keeping $DATA and your files
TEXT
}
die() { echo "Error: $*" >&2; exit 1; }
saved() { [[ -f $ENV_FILE ]] && sed -n "s/^$1=\"\(.*\)\"$/\1/p" "$ENV_FILE" || true; }

services=$(saved ALLOWED_SYSTEMD_SERVICES)
root=$(saved MANAGED_ROOT); root=${root:-/srv/serverdock}
terminal=$(saved ENABLE_TERMINAL); terminal=${terminal:-false}
port=$(saved PORT); port=${port:-8787}
uninstall=false

while (($#)); do
  case $1 in
    --services) services=${2-}; shift ;;
    --root) root=${2-}; shift ;;
    --terminal) case ${2-} in on) terminal=true ;; off) terminal=false ;; *) die "--terminal takes on or off" ;; esac; shift ;;
    --port) port=${2-}; shift ;;
    --uninstall) uninstall=true ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $1" ;;
  esac
  shift || die "missing value"
done

[[ $EUID -eq 0 ]] || die "run it with sudo"
[[ -d /run/systemd/system ]] || die "this server does not use systemd"

if $uninstall; then
  systemctl disable --now serverdock 2>/dev/null || true
  rm -f "$UNIT" "$SUDOERS" "$ENV_FILE"
  rm -rf "$APP"
  systemctl daemon-reload
  echo "ServerDock removed. Its database is still in $DATA."
  exit 0
fi

services=${services// /}
[[ -z $services || $services =~ ^[A-Za-z0-9_][A-Za-z0-9@_.-]*(,[A-Za-z0-9_][A-Za-z0-9@_.-]*)*$ ]] || die "invalid service list: $services"
[[ $root =~ ^/[A-Za-z0-9@_.\ /-]+$ && $root != *..* ]] || die "--root needs an absolute path below /"
[[ $port =~ ^[0-9]{2,5}$ ]] || die "invalid port: $port"
python3 -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null || die "Python 3.11 or newer is required"
python3 -c 'import venv, ensurepip' 2>/dev/null || die "the Python venv module is missing (on Debian or Ubuntu: apt install python3-venv)"
command -v visudo >/dev/null || die "sudo is required"

# Downloaded packages include the built panel. Build it when it is missing or its source has changed.
built=$SOURCE/frontend/dist/index.html
if [[ ! -f $built || -n $(find "$SOURCE"/frontend/{src,public,index.html,package-lock.json} -newer "$built" -print -quit) ]]; then
  command -v npm >/dev/null || die "Node.js 22 or newer is required to build the panel. The package in Releases does not need it"
  echo "Building the panel…"
  # Built as the owner of the checkout, so root leaves no files behind in it.
  owner=$(stat -c %U "$SOURCE")
  (cd "$SOURCE/frontend" && sudo -H -u "$owner" env "PATH=$PATH" sh -c 'npm ci --no-fund --no-audit && npm run build') >/dev/null
fi

echo "Installing…"
id serverdock &>/dev/null || useradd --system --user-group --home-dir "$DATA" --shell /bin/bash serverdock
usermod -aG systemd-journal serverdock
install -d -o serverdock -g serverdock -m 700 "$DATA"
[[ -d $root ]] || install -d -o serverdock -g serverdock "$root"

install -d "$APP/backend" "$APP/frontend"
rm -rf "$APP/backend/app" "$APP/frontend/dist"
cp -r "$SOURCE/backend/app" "$APP/backend/app"
cp -r "$SOURCE/frontend/dist" "$APP/frontend/dist"
chown -R root:root "$APP/backend" "$APP/frontend"
chmod -R u=rwX,go=rX "$APP/backend" "$APP/frontend"
[[ -x $APP/venv/bin/python ]] || python3 -m venv "$APP/venv"
"$APP/venv/bin/pip" install --quiet --disable-pip-version-check -r "$SOURCE/backend/requirements.txt"

cat > "$ENV_FILE" <<TEXT
MANAGED_ROOT="$root"
ALLOWED_SYSTEMD_SERVICES="$services"
ENABLE_TERMINAL="$terminal"
DATABASE_PATH="$DATA/serverdock.db"
PORT="$port"
TEXT

# The panel may run exactly these commands as root, and nothing else.
rules=$(mktemp)
trap 'rm -f "$rules"' EXIT
systemctl_path=$(command -v systemctl)
IFS=, read -ra names <<< "$services"
for name in "${names[@]}"; do
  for action in start stop restart enable disable; do
    echo "serverdock ALL=(root) NOPASSWD: $systemctl_path $action ${name%.service}.service"
  done
done > "$rules"
echo "serverdock ALL=(root) NOPASSWD: $systemctl_path reboot" >> "$rules"
visudo -cqf "$rules" || die "could not create the sudo rules"
install -m 440 "$rules" "$SUDOERS"

cat > "$UNIT" <<TEXT
[Unit]
Description=ServerDock control panel
After=network.target

[Service]
User=serverdock
WorkingDirectory=$APP/backend
EnvironmentFile=$ENV_FILE
Environment=PATH=$PATH
ExecStart=$APP/venv/bin/uvicorn --factory app.main:app --host 127.0.0.1 --port $port --no-access-log
Restart=on-failure
TimeoutStopSec=10
ProtectSystem=full

[Install]
WantedBy=multi-user.target
TEXT
systemctl daemon-reload
systemctl enable --quiet serverdock
systemctl restart serverdock

for _ in {1..20}; do
  state=$("$APP/venv/bin/python" - "$port" 2>/dev/null <<'PY' || true
import json, sys, urllib.request
print(json.load(urllib.request.urlopen(f'http://127.0.0.1:{sys.argv[1]}/api/session', timeout=2))['state'])
PY
)
  [[ -n $state ]] && break
  sleep 0.5
done
[[ -n $state ]] || die "ServerDock did not start. See: journalctl -u serverdock -n 50"

echo
echo "ServerDock is running. From your own computer:"
echo "  ssh -L $port:127.0.0.1:$port ${SUDO_USER:-user}@this-server"
echo "  then open http://localhost:$port"
if [[ $state == setup ]]; then
  echo
  journalctl -u serverdock -n 20 -o cat | grep -o 'Setup code: .*' | tail -n 1 ||
    echo "Find your setup code with: sudo journalctl -u serverdock | grep code"
fi
runuser -u serverdock -- test -w "$root" || echo "Note: the serverdock user cannot write to $root, so Files is read-only there."
