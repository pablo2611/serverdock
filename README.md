<p align="center"><img src="frontend/public/favicon.svg" width="72" alt=""></p>
<h1 align="center">ServerDock</h1>
<p align="center">A private control panel for one Linux VPS.<br>Metrics, services, logs and files, with Claude Code, Codex, MCP and an API built in.</p>
<p align="center"><a href="README.es.md">Español</a> · <a href="https://github.com/pablo2611/serverdock/releases/latest/download/serverdock-demo.html">Demo</a> · <a href="https://github.com/pablo2611/serverdock/releases/latest">Download</a> · <a href="#install">Install</a> · <a href="#adapt-it">Adapt it</a> · <a href="SECURITY.md">Security</a></p>

![Overview with CPU, memory and network charts](docs/screenshots/overview.png)

ServerDock runs on the VPS it manages and listens only on that machine. You open it through an SSH tunnel, so there is no public port, no third-party service, and no SSH key to hand over.

> **New version.** The interface, access, files, MCP and API are tested. The installer, service control and console have not been run on a Linux server yet, so try it on a test server first.

## Try it without a server

Download [serverdock-demo.html](https://github.com/pablo2611/serverdock/releases/latest/download/serverdock-demo.html) and open it with a double click. It is the real interface on an invented server: you can stop services, edit files, open terminals and create keys, and nothing leaves the page.

## What it does

| | |
|---|---|
| **Overview** | Says in one sentence whether anything needs attention. Live CPU, memory, disk and network, with ten minutes of history and the busiest processes. |
| **Services** | Status, start, stop, restart and start at boot for the systemd services you list. |
| **Logs** | Follows a service's journal live, with search, a severity filter and export. |
| **Files** | Browse, upload, download, rename, delete and edit text files inside one folder. Warns you if a file changed on the server while you were editing it. |
| **Agents** | Installs and opens Claude Code or Codex on the server, inside the project you choose. They keep working when you close the browser. |
| **MCP and API** | Lets Claude Code, Codex or your scripts use the server from your computer, with read-only or full-control keys. |
| **Console** | Real terminals in tabs that survive a page reload. |
| **Search** | `Ctrl K` jumps to any screen, restarts a service or opens an agent. |
| **Activity** | A record of sign-ins and changes, and which key made them. |

| Agents | MCP and API |
|---|---|
| ![Claude Code and Codex on the server](docs/screenshots/agents.png) | ![Keys and connection instructions](docs/screenshots/connections.png) |
| **Live logs** | **Files, light theme** |
| ![Live logs of a service](docs/screenshots/logs.png) | ![File browser in the light theme](docs/screenshots/files.png) |

<sub>The screenshots come from the demo. All data in them is invented.</sub>

## Install

You need a Linux server with systemd and Python 3.11 or newer.

```bash
curl -LO https://github.com/pablo2611/serverdock/releases/latest/download/serverdock-0.9.0.tar.gz
tar -xzf serverdock-0.9.0.tar.gz
cd serverdock-0.9.0
sudo ./install.sh --services nginx,my-bot --terminal on
```

`--terminal on` enables the console and the agents. Leave it out if you only want the panel. Installing the agents also needs Node.js 22 or newer on the server.

The installer prints a setup code. Then, on your own computer:

```bash
ssh -L 8787:127.0.0.1:8787 user@your-vps
```

Open <http://localhost:8787>, enter the code and create your administrator.

### Change settings or update

Run the installer again. It keeps your settings and changes only what you pass.

| Option | Effect |
|---|---|
| `--services a,b` | Services the panel can see and control |
| `--root /path` | Folder shown in Files. Default: `/srv/serverdock` |
| `--terminal on` | Turns on the console, Claude Code and Codex |
| `--port 8787` | Local port |
| `--uninstall` | Removes ServerDock and keeps its database and your files |

To update, download the new version and run its installer. If you clone the repository instead, you also need Node.js 22 or newer to build the interface.

## Use it from Claude Code or Codex

Create a key in **MCP and API** and the panel gives you the finished command. With the tunnel open, for Claude Code:

```bash
claude mcp add --transport http --scope user serverdock http://localhost:8787/mcp \
  --header "Authorization: Bearer YOUR_KEY"
```

For Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.serverdock]
url = "http://localhost:8787/mcp"
http_headers = { "Authorization" = "Bearer YOUR_KEY" }
```

Then ask things like *"why did my-bot stop last night?"*. The same key works with the API:

```bash
curl -H "Authorization: Bearer YOUR_KEY" http://localhost:8787/api/metrics
```

## Adapt it

Nothing in the code belongs to a particular server. Everything specific is an installer option, saved in `/etc/serverdock.env`. To go further:

| To change | Edit |
|---|---|
| Colors and typography | The variables at the top of `frontend/src/style.css` |
| Name and logo | `frontend/src/main.ts` and `frontend/public/favicon.svg` |
| Texts and languages | `t('Español', 'English')` next to each text in `frontend/src/` |
| Screens | One file each in `frontend/src/views/`, listed in `frontend/src/main.ts` |
| MCP tools | `backend/app/mcp_server.py` |
| Another agent | `PACKAGES` in `backend/app/agents.py`, then its name in `frontend/src/views/` |

Run `sudo ./install.sh` again and it rebuilds what you changed.

## How it works

```text
your browser ── SSH tunnel ──▶ 127.0.0.1:8787 on the VPS
                               FastAPI, running as the "serverdock" user
                               ├─ psutil      metrics and processes
                               ├─ systemctl   only the services you listed
                               ├─ journalctl  live logs
                               ├─ one folder  files
                               ├─ /mcp        MCP server for agents
                               └─ terminals   shell, Claude Code, Codex
```

The panel does not run as root. For services, `sudo` allows only `start`, `stop`, `restart`, `enable` and `disable` on the names you chose, plus restarting the server. See [SECURITY.md](SECURITY.md) for details and limits.

## Development

```bash
# Terminal 1: API
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
MANAGED_ROOT=.data/files DATABASE_PATH=.data/panel.db uvicorn --factory app.main:app --port 8787 --reload

# Terminal 2: interface, at http://localhost:5173
cd frontend
npm ci
npm run dev
```

`npm run build:demo` builds the demo into `frontend/dist-demo/`.

Run the tests with `pytest -n auto` inside `backend/`. The API also starts on Windows and macOS, where services, logs or the console may be unavailable.

```text
backend/app/     API, MCP server, agents and terminals
backend/tests/   Tests
frontend/src/    Interface in TypeScript, without a framework
install.sh       Installer and updater
scripts/         Builds the release downloads
```

## License

[MIT](LICENSE). You can use, change and share it.
