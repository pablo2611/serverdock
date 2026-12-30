<p align="center"><img src="frontend/public/favicon.svg" width="72" alt=""></p>
<h1 align="center">ServerDock</h1>
<p align="center">Un panel privado para administrar un VPS Linux.<br>Métricas, servicios, registros y archivos, con Claude Code, Codex, MCP y API integrados.</p>
<p align="center"><a href="README.md">English</a> · <a href="https://github.com/pablo2611/serverdock/releases/latest/download/serverdock-demo.html">Demo</a> · <a href="https://github.com/pablo2611/serverdock/releases/latest">Descargar</a> · <a href="#instalación">Instalación</a> · <a href="#adáptalo">Adáptalo</a> · <a href="SECURITY.md">Seguridad</a></p>

![Vista general con gráficos de CPU, memoria y red](docs/screenshots/overview.png)

ServerDock se ejecuta en el VPS que administra y solo escucha en esa máquina. Entras por un túnel SSH, así que no hay puertos públicos, ni servicios de terceros, ni claves SSH que entregar.

> **Versión nueva.** La interfaz, el acceso, los archivos, MCP y la API están probados. El instalador, el control de servicios y la consola aún no se han ejecutado en un servidor Linux, así que pruébalo antes en uno de pruebas.

## Pruébalo sin servidor

Descarga [serverdock-demo.html](https://github.com/pablo2611/serverdock/releases/latest/download/serverdock-demo.html) y ábrelo con doble clic. Es la interfaz real sobre un servidor inventado: puedes detener servicios, editar archivos, abrir terminales y crear claves, y nada sale de la página.

## Qué hace

| | |
|---|---|
| **General** | Dice en una frase si algo necesita atención. CPU, memoria, disco y red en directo, con diez minutos de historial y los procesos que más consumen. |
| **Servicios** | Estado, inicio, parada, reinicio y arranque automático de los servicios de systemd que elijas. |
| **Registros** | Sigue en directo el journal de un servicio, con búsqueda, filtro por gravedad y exportación. |
| **Archivos** | Explora, sube, descarga, renombra, elimina y edita archivos de texto dentro de una carpeta. Avisa si un archivo cambió en el servidor mientras lo editabas. |
| **Agentes** | Instala y abre Claude Code o Codex en el servidor, dentro del proyecto que elijas. Siguen trabajando aunque cierres el navegador. |
| **MCP y API** | Permite que Claude Code, Codex o tus scripts usen el servidor desde tu ordenador, con claves de solo lectura o de control total. |
| **Consola** | Terminales reales en pestañas que se conservan al recargar la página. |
| **Buscador** | `Ctrl K` va a cualquier pantalla, reinicia un servicio o abre un agente. |
| **Actividad** | Un registro de los inicios de sesión y los cambios, y qué clave los hizo. |

| Agentes | MCP y API |
|---|---|
| ![Claude Code y Codex en el servidor](docs/screenshots/agents.png) | ![Claves e instrucciones de conexión](docs/screenshots/connections.png) |
| **Registros en directo** | **Archivos, tema claro** |
| ![Registros en directo de un servicio](docs/screenshots/logs.png) | ![Explorador de archivos con tema claro](docs/screenshots/files.png) |

<sub>Las capturas salen de la demo. Todos sus datos son inventados.</sub>

## Instalación

Necesitas un servidor Linux con systemd y Python 3.11 o posterior.

```bash
curl -LO https://github.com/pablo2611/serverdock/releases/latest/download/serverdock-0.9.0.tar.gz
tar -xzf serverdock-0.9.0.tar.gz
cd serverdock-0.9.0
sudo ./install.sh --services nginx,mi-bot --terminal on
```

`--terminal on` activa la consola y los agentes. Quítalo si solo quieres el panel. Para instalar los agentes, el servidor necesita además Node.js 22 o posterior.

El instalador muestra un código. Después, en tu ordenador:

```bash
ssh -L 8787:127.0.0.1:8787 usuario@tu-vps
```

Abre <http://localhost:8787>, introduce el código y crea tu administrador.

### Cambiar ajustes o actualizar

Vuelve a ejecutar el instalador. Conserva tus ajustes y solo cambia lo que indiques.

| Opción | Efecto |
|---|---|
| `--services a,b` | Servicios que el panel puede ver y controlar |
| `--root /ruta` | Carpeta que muestra Archivos. Por defecto: `/srv/serverdock` |
| `--terminal on` | Activa la consola, Claude Code y Codex |
| `--port 8787` | Puerto local |
| `--uninstall` | Quita ServerDock y conserva su base de datos y tus archivos |

Para actualizar, descarga la versión nueva y ejecuta su instalador. Si prefieres clonar el repositorio, necesitas además Node.js 22 o posterior para compilar la interfaz.

## Úsalo desde Claude Code o Codex

Crea una clave en **MCP y API** y el panel te da el comando ya preparado. Con el túnel abierto, para Claude Code:

```bash
claude mcp add --transport http --scope user serverdock http://localhost:8787/mcp \
  --header "Authorization: Bearer TU_CLAVE"
```

Para Codex, en `~/.codex/config.toml`:

```toml
[mcp_servers.serverdock]
url = "http://localhost:8787/mcp"
http_headers = { "Authorization" = "Bearer TU_CLAVE" }
```

Después pide cosas como *"¿por qué se paró mi-bot anoche?"*. La misma clave sirve para la API:

```bash
curl -H "Authorization: Bearer TU_CLAVE" http://localhost:8787/api/metrics
```

## Adáptalo

Nada en el código pertenece a un servidor concreto. Todo lo específico es una opción del instalador, guardada en `/etc/serverdock.env`. Para ir más allá:

| Para cambiar | Edita |
|---|---|
| Colores y tipografía | Las variables al principio de `frontend/src/style.css` |
| Nombre y logotipo | `frontend/src/main.ts` y `frontend/public/favicon.svg` |
| Textos e idiomas | `t('Español', 'English')` junto a cada texto en `frontend/src/` |
| Pantallas | Un archivo por pantalla en `frontend/src/views/`, listadas en `frontend/src/main.ts` |
| Herramientas MCP | `backend/app/mcp_server.py` |
| Otro agente | `PACKAGES` en `backend/app/agents.py` y después su nombre en `frontend/src/views/` |

Vuelve a ejecutar `sudo ./install.sh` y recompilará lo que hayas cambiado.

## Cómo funciona

```text
tu navegador ── túnel SSH ──▶ 127.0.0.1:8787 en el VPS
                              FastAPI, con el usuario "serverdock"
                              ├─ psutil       métricas y procesos
                              ├─ systemctl    solo los servicios elegidos
                              ├─ journalctl   registros en directo
                              ├─ una carpeta  archivos
                              ├─ /mcp         servidor MCP para agentes
                              └─ terminales   shell, Claude Code, Codex
```

El panel no se ejecuta como root. Para los servicios, `sudo` solo permite `start`, `stop`, `restart`, `enable` y `disable` sobre los nombres que elijas, además de reiniciar el servidor. En [SECURITY.md](SECURITY.md) están los detalles y los límites.

## Desarrollo

```bash
# Terminal 1: API
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
MANAGED_ROOT=.data/files DATABASE_PATH=.data/panel.db uvicorn --factory app.main:app --port 8787 --reload

# Terminal 2: interfaz, en http://localhost:5173
cd frontend
npm ci
npm run dev
```

`npm run build:demo` crea la demo en `frontend/dist-demo/`.

Las pruebas se ejecutan con `pytest -n auto` dentro de `backend/`. La API también arranca en Windows y macOS, donde los servicios, los registros o la consola pueden no estar disponibles.

## Licencia

[MIT](LICENSE). Puedes usarlo, cambiarlo y compartirlo.
