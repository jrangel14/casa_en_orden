# Despliegue de la API en Railway

Hosting: **Railway, plan Hobby** (D-48). La API corre como un contenedor construido con el `Dockerfile` de la
raíz; `railway.json` le dice a Railway cómo construirlo, dónde está el healthcheck y cuándo reiniciarlo.
La base sigue en **Supabase**: Railway solo ejecuta la API.

## Cómo funciona

| Pieza | Qué hace |
|---|---|
| `Dockerfile` | Dos etapas sobre `node:26-slim`. **build**: `npm ci` + `npm run build`. **final**: `NODE_ENV=production`, `npm ci --omit=dev`, solo `dist/`, usuario `node` (no root), `CMD ["node", "dist/server.js"]` |
| `.dockerignore` | Deja fuera `node_modules`, `.env*`, `tests`, `docs`, `supabase`, `.git`… (nunca entra un `.env` a la imagen) |
| `railway.json` | Build por Dockerfile; healthcheck `GET /api/v1/salud` (120 s de margen); reinicio `ON_FAILURE` hasta 10 veces |
| `server.ts` | Conecta a la base **antes** de escuchar: si Supabase no responde, el proceso sale y el healthcheck falla (el despliegue nuevo no reemplaza al anterior) |

**Las migraciones NO se corren al arrancar.** El esquema se maneja en `supabase/migrations/` como siempre:
crear el archivo, aplicarlo en Supabase (MCP `supabase` o el SQL Editor) y **después** desplegar el código
que lo usa. Si un cambio rompe la versión anterior, coordinar el orden (primero lo compatible).

## Variables de entorno en Railway

En el servicio: **Variables** → *Raw Editor* (o una por una). Nunca se suben al repositorio.
Railway las inyecta como variables del proceso; la API no lee `.env` en el contenedor.

| Variable | Obligatoria | Valor en Railway | Para qué sirve |
|---|:-:|---|---|
| `NODE_ENV` | — | (ya viene `production` en la imagen) | Activa el modo producción: `/salud` reducida, logs JSON en nivel info, sin SQL, `TRUST_PROXY=1` y CORS cerrado por defecto |
| `PORT` | — | **No definirla** | Railway la asigna; la API escucha ahí (por defecto 3000) |
| `DB_HOST` | Sí | Host del *Transaction pooler* de Supabase (`aws-…pooler.supabase.com`) | Servidor de la base. Con "supabase" en el host se usa SSL |
| `DB_PORT` | — | `6543` | Puerto del pooler en modo transacción |
| `DB_NAME` | — | `postgres` | Base de datos |
| `DB_USER` | Sí | `postgres.<ref-del-proyecto>` | Usuario del pooler |
| `DB_PASSWORD` | Sí | Contraseña de la base (Supabase → *Project Settings → Database*) | — |
| `JWT_ACCESS_SECRET` | Sí | Secreto aleatorio de 64 bytes (ver abajo), **distinto** del de desarrollo | Firma los access tokens. Cambiarlo invalida los access vigentes (duran 15 min) |
| `REFRESH_TOKEN_SECRET` | Sí | Otro secreto aleatorio, distinto del anterior | Clave del HMAC con que se guardan los refresh. **Cambiarlo cierra todas las sesiones** |
| `JWT_ACCESS_EXPIRES` | — | `15m` | Vida del access token (`15m`, `1h`…) |
| `JWT_REFRESH_DAYS` | — | `30` | Vida del refresh token en días |
| `REFRESH_GRACIA_SEG` | — | `30` | Segundos en que reusar un refresh recién rotado es "petición concurrente" y no robo |
| `AUTH_RATE_LIMIT_MAX` | — | `10` | Peticiones por IP a login, registro y refresh en cada ventana |
| `AUTH_RATE_LIMIT_VENTANA_MIN` | — | `15` | Ventana del límite, en minutos |
| `MAX_HOGARES_PROPIOS` | — | `3` | Hogares donde un usuario puede ser propietario |
| `MAX_MEMBRESIAS_POR_USUARIO` | — | `10` | Hogares activos a los que puede pertenecer un usuario |
| `MAX_CATEGORIAS_POR_HOGAR` | — | `50` | Categorías activas por hogar |
| `MAX_SERVICIOS_POR_HOGAR` | — | `20` | Servicios recurrentes activos por hogar |
| `TRUST_PROXY` | — | **No definirla** (vale 1 en producción) | Saltos de proxy de confianza para tomar la IP real de `X-Forwarded-For` (Railway tiene un proxy delante). Afecta el rate limit y la IP de la auditoría |
| `CORS_ORIGENES` | — | **No definirla** mientras solo exista la app nativa | Orígenes web permitidos, separados por comas (`https://app.casaenorden.co`). La app nativa no envía `Origin` y siempre pasa; un origen fuera de la lista recibe 403 `ORIGEN_NO_PERMITIDO` |
| `POLITICA_DATOS_VERSION` | — | Versión publicada de la política (p. ej. `2026-12`) | Se guarda con la fecha cuando alguien se registra (Ley 1581). Al publicar una política nueva, subir la versión |
| `CORREO_PROVEEDOR` | Sí | `brevo` | En producción solo se acepta `brevo` (con `consola` los códigos irían al log y nadie los recibiría) |
| `BREVO_API_KEY` | Sí | Clave de la API de Brevo (ver abajo) | Envía los correos con los códigos de verificación y recuperación |
| `CORREO_REMITENTE` | Sí | Remitente **verificado** en Brevo (p. ej. `no-responder@<tu-dominio>`) | Dirección "De" de los correos |
| `CORREO_REMITENTE_NOMBRE` | — | `Casa en Orden` | Nombre que ve el destinatario |
| `LOG_SQL` | — | No definirla | En producción se ignora: el SQL nunca se registra |

Generar cada secreto (uno distinto por variable):

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('base64url'))"
```

Si la API arranca con una variable inválida, el log muestra `Variables de entorno inválidas: { … }` con el
nombre y el motivo, y el proceso termina (el healthcheck falla y Railway conserva la versión anterior).

## Correo con Brevo

Los códigos de 6 dígitos (verificar correo y recuperar contraseña) se envían con la API transaccional de
Brevo (D-53). Antes del primer despliegue:

1. Crear la cuenta en Brevo (el plan gratis alcanza para empezar).
2. **Senders, Domains & Dedicated IPs → Domains**: agregar el dominio y crear en el DNS los registros que
   pide (DKIM y DMARC; SPF si aplica). Sin dominio propio, verificar al menos el correo remitente en
   *Senders*. Con el dominio autenticado los correos no llegan a spam.
3. **SMTP & API → API Keys → Generate a new API key**: copiarla en `BREVO_API_KEY` en Railway.
4. `CORREO_REMITENTE` = una dirección de ese dominio o el remitente verificado.
5. Probar: registrarse desde la app (o `POST /api/v1/auth/registro`) y revisar que llegue el código. En
   Brevo, *Transactional → Logs* muestra cada envío y su estado.

Si Brevo falla, el registro igual se completa (el usuario puede pedir otro código) y el error queda en
los logs como `No se pudo enviar el código de verificación…`. En desarrollo, con `CORREO_PROVEEDOR=consola`,
el código aparece en la terminal: `[correo] Para <correo>: 123456 es tu código…`.

## Primer despliegue

1. Railway → **New Project → Deploy from GitHub repo** → `jrangel14/casa_en_orden` (autorizar la app de
   Railway en GitHub para ese repositorio).
2. En el servicio → **Settings**:
   - *Source*: rama **`main`** (producción se despliega solo desde `main`).
   - *Wait for CI*: activado, para que solo despliegue si el workflow `ci` pasó en verde.
   - *Networking → Generate Domain*: crea la URL pública (`https://<servicio>.up.railway.app`).
   - *Region*: la más cercana a Supabase (`us-east`), para menos latencia con la base.
3. **Variables**: cargar las de la tabla anterior.
4. Railway detecta `railway.json` y construye con el `Dockerfile`. Verificar:
   ```bash
   curl https://<servicio>.up.railway.app/api/v1/salud
   # {"estado":"ok","baseDatos":"conectada"}
   ```
5. Configurar esa URL como `baseURL` de Axios en la app móvil (`…/api/v1`).

## Desplegar una versión nueva

Flujo normal: rama de trabajo → PR a `develop` (CI) → PR de `develop` a `main` (CI) → merge. Railway ve el
push a `main`, espera el `ci` en verde, construye la imagen, la arranca y **solo cambia el tráfico cuando
`/api/v1/salud` responde 200**. Si el healthcheck falla, la versión anterior sigue atendiendo.

- **Volver atrás**: *Deployments* → un despliegue anterior → **Redeploy** (o revertir el commit en `main`).
- **Redesplegar sin cambios** (p. ej. tras cambiar una variable): Railway redespliega solo al guardar
  variables; si no, *Deployments → ⋮ → Redeploy*.

## Revisar logs

- Panel: servicio → **Deployments** → el despliegue → **View Logs** (*Build Logs* y *Deploy Logs*), o la
  pestaña **Observability** para buscar en todos.
- CLI (`npm i -g @railway/cli`, luego `railway login` y `railway link` en la carpeta del repo):
  ```bash
  railway logs              # logs del despliegue actual
  railway logs --build      # logs de la construcción
  ```
- Formato: una línea JSON por evento (pino). Campos útiles: `level` (30 info, 40 warn, 50 error, 60 fatal),
  `msg` (p. ej. `POST /api/v1/auth/login → 401 (324 ms)`), `req.ip`, `res.statusCode`, `responseTime`.
  Filtro de errores en Observability: `@level:50` o buscar `"Error no controlado"`.
- Los logs **no** contienen SQL, cuerpos de petición, contraseñas, tokens ni los datos de los errores de
  Sequelize (`sql`, `parameters`, `parent`…, ver `REDACT` en `config/logger.ts`).

## Probar la imagen en local

```bash
docker build -t casa-en-orden-api .
docker run --rm --env-file .env -e NODE_ENV=production -e PORT=8080 \n  -e CORREO_PROVEEDOR=brevo -e BREVO_API_KEY=clave-falsa -e CORREO_REMITENTE=pruebas@ejemplo.com \n  -p 8080:8080 casa-en-orden-api
curl localhost:8080/api/v1/salud
```

`NODE_ENV=production` se fuerza porque el `.env` local dice `development` y en ese modo el logger usa
`pino-pretty`, que no está en la imagen (es dependencia de desarrollo). Producción exige Brevo: con la clave
falsa la API arranca, pero los correos fallarán (usa tu clave real para probarlos). Ojo: así se conecta a la
base real.
