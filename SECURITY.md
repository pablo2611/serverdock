# Security / Seguridad

## English

ServerDock can stop services, delete files and, if you enable it, open a shell. Treat access to the panel like access to the server.

**It has not had an independent security review. Keep it behind the SSH tunnel rather than publishing it on the internet.**

### Protections

- **Local only.** It listens on `127.0.0.1`.
- **One administrator.** Creating it needs a one-time code from the server log. There is no open registration.
- **Passwords and sessions.** Passwords are stored with scrypt. Sessions last 8 hours, can be revoked, and use an `HttpOnly`, `SameSite=Strict` cookie. Five failed attempts block that address for 15 minutes.
- **Cross-site requests** from other origins are refused, WebSockets included.
- **Limited user.** The process runs as `serverdock`, not root. `sudo` allows only `start`, `stop`, `restart`, `enable` and `disable` on the listed services, and restarting the server.
- **API keys** are stored as hashes and can be revoked at any time. Read-only keys cannot change anything. No key can open a terminal, manage keys, change the password or restart the server.
- **Files** are confined to one folder. Symbolic links that lead outside it are not followed.
- **The console and agents** are off by default and run as `serverdock`.

### Limits

- Through the tunnel, every visitor has the same address. Failed attempts by another user of the server can temporarily block your sign-in too.
- Other accounts on the VPS can reach the sign-in page.
- Whoever has the panel password can delete anything in the managed folder. Keep backups.
- With the console on, a signed-in user can read whatever the `serverdock` account can, including the panel's own database.
- A read-only key can still read every file in the managed folder, including any secrets kept there.
- An agent given a full-control key can change services and delete files. Text in logs or files may try to mislead it, so review what it does.
- Claude Code and Codex send what they read to their providers. Their sign-in data is stored in the `serverdock` account.
- There is no second factor.

If you publish it anyway, put it behind an HTTPS reverse proxy on the same server that keeps the original `Host` header.

### Reporting

Report vulnerabilities privately to the project owner. Never post passwords, keys, databases or `.env` files in public issues.

## Español

ServerDock puede detener servicios, borrar archivos y, si lo activas, abrir una shell. Trata el acceso al panel como el acceso al servidor.

**No ha pasado una revisión de seguridad independiente. Úsalo por el túnel SSH en lugar de publicarlo en internet.**

### Protecciones

- **Solo local.** Escucha en `127.0.0.1`.
- **Un único administrador.** Para crearlo hace falta un código de un solo uso del registro del servidor. No hay registro abierto.
- **Contraseñas y sesiones.** Las contraseñas se guardan con scrypt. Las sesiones duran 8 horas, se pueden revocar y usan una cookie `HttpOnly` y `SameSite=Strict`. Cinco intentos fallidos bloquean esa dirección 15 minutos.
- **Las peticiones de otros orígenes** se rechazan, también en los WebSockets.
- **Usuario limitado.** El proceso usa `serverdock`, no root. `sudo` solo permite `start`, `stop`, `restart`, `enable` y `disable` en los servicios elegidos, y reiniciar el servidor.
- **Las claves de API** se guardan como hashes y se pueden revocar en cualquier momento. Las de solo lectura no pueden cambiar nada. Ninguna clave puede abrir una terminal, gestionar claves, cambiar la contraseña ni reiniciar el servidor.
- **Los archivos** se limitan a una carpeta. No se siguen enlaces simbólicos que salgan de ella.
- **La consola y los agentes** están desactivados por defecto y usan el usuario `serverdock`.

### Límites

- Por el túnel, todos los visitantes tienen la misma dirección. Los intentos fallidos de otro usuario del servidor también pueden bloquear tu acceso un rato.
- Otras cuentas del VPS pueden llegar a la pantalla de acceso.
- Quien tenga la contraseña puede borrar todo lo que haya en la carpeta administrada. Haz copias de seguridad.
- Con la consola activada, quien inicie sesión puede leer todo lo que lea la cuenta `serverdock`, incluida la base de datos del panel.
- Una clave de solo lectura puede leer todos los archivos de la carpeta administrada, incluidos los secretos que guardes allí.
- Un agente con una clave de control total puede cambiar servicios y borrar archivos. El texto de registros o archivos puede intentar engañarlo, así que revisa lo que hace.
- Claude Code y Codex envían lo que leen a sus proveedores. Sus datos de acceso se guardan en la cuenta `serverdock`.
- No hay segundo factor.

Si aun así lo publicas, ponlo detrás de un proxy inverso HTTPS en el mismo servidor que conserve la cabecera `Host` original.

### Avisos

Comunica las vulnerabilidades en privado al propietario. Nunca publiques contraseñas, claves, bases de datos ni archivos `.env` en incidencias públicas.
