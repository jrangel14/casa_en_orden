# Casa en Orden — Backend (API)

App móvil para que parejas, roommates o familias registren los gastos del hogar (servicios y mercado),
vean en tiempo real quién le debe a quién y reciban consejos financieros. Primer hogar usuario:
Camilo y Brianis (fundadores). Luego se abre a otros hogares (freemium).
Este repo es SOLO la API. La app móvil vive en otro repo (`casa-en-orden-mobile`).

Contexto completo del producto: `docs/contexto-proyecto.md` · Decisiones: `docs/decisiones.md` ·
Modelo de datos: `docs/modelo-datos.md` · Avance: `docs/plan-backend.md`. Léelos cuando la tarea los necesite.

## Stack

- Node.js 26 LTS · Express 5 · TypeScript (strict, ESM, `module: NodeNext`) · npm (NO usar pnpm ni yarn)
- PostgreSQL en Supabase (proyecto `CasaEnOrden`, ref `hwagtxbihitashmmvshc`, us-east-1)
- Acceso a datos: **100 % Sequelize 6** con modelos TypeScript sobre las tablas y vistas existentes
  (`pg` solo como driver). **Prohibido** `sequelize.query` y `literal()` en `src/`: todo con modelos y la
  API de Sequelize (`fn`, `col`, `Op`, `where`). NUNCA `sync()`: el esquema lo manejan las migraciones SQL.
  No se usa Prisma.
- Validación: Zod 4 · Logs: pino · Seguridad: helmet, cors
- Auth propia: JWT (access corto + refresh opaco con rotación en tabla `sesiones`, guardado como
  HMAC-SHA256), contraseñas argon2id, `express-rate-limit` por IP
- CI/CD: GitHub + GitHub Actions. Hosting de la API: Railway, plan Hobby (D-48; `Dockerfile`, `railway.json`, guía en `docs/despliegue.md`)
- App móvil (otro repo): React Native + Expo SDK 58, React Native Paper, TanStack Query + Axios

## Comandos

```bash
npm install
npm run dev         # tsx watch con .env → http://localhost:3000/api/v1
npm run typecheck   # tsc --noEmit
docker compose -f docker-compose.test.yml up -d   # PostgreSQL 17 de pruebas (puerto 54329)
npm test            # todas: unitarias (tests/unit/) + integración con Supertest (tests/integration/)
npm run test:unit   # solo unitarias (no necesitan base)
npm run test:watch  # Vitest en modo watch
npm run build       # compila a dist/
npm start           # node dist/server.js
```

Verificación rápida: `GET /api/v1/salud` debe responder `{ estado: "ok", baseDatos: "conectada" }`.
Al arrancar, la terminal muestra `Base de datos conectada (… ms)`; si la base no responde, la API no arranca.
Logs en desarrollo: una línea por petición (`pino-pretty`). Para ver el SQL: `LOG_SQL=true` en `.env`.

## Arquitectura (por capas)

Flujo único: `routes → controllers → services → repositories → db`

```
src/
├─ server.ts / app.ts      arranque y composición de middlewares
├─ config/                 env.ts (Zod), logger.ts
├─ routes/                 index.ts monta todo bajo /api/v1; <modulo>.routes.ts
├─ controllers/            <modulo>.controller.ts — solo HTTP (req/res)
├─ services/               <modulo>.service.ts — reglas de negocio
├─ repositories/           <modulo>.repository.ts — ÚNICO lugar que accede a datos; devuelven objetos planos
├─ models/                 un modelo Sequelize por tabla (<tabla>.model.ts) y por vista (vw-*.model.ts, solo
│                          lectura); index.ts con TODAS las asociaciones
├─ schemas/                <modulo>.schema.ts — esquemas Zod de entrada (los usa `validate` en las rutas)
├─ middlewares/            autenticar, autorizar, validate, limitar-peticiones, error-handler, not-found
├─ errors/                 AppError, NoEncontradoError, NoAutorizadoError, ProhibidoError
├─ constants/              estado.ts (ESTADO.ACTIVO = 1, ESTADO.INACTIVO = -1)
├─ db/sequelize.ts         instancia de Sequelize, OpcionesTx, esViolacionUnica()
├─ integrations/           servicios externos (push Expo, IA de facturas)
├─ jobs/                   tareas programadas (recordatorios)
├─ utils/                  funciones puras: fechas, reparto, liquidacion (transferencias), moneda (formatearCop),
│                          tokens, contraseñas, códigos — con pruebas en tests/unit/
├─ types/
```

Reglas de capas (las detalla `.claude/rules/`):
- Controllers no importan `db/` ni `models/`. Services no importan `express` ni `models/`. Solo repositories
  usan los modelos, y devuelven objetos planos (nunca instancias del modelo).
- Importar los modelos siempre desde `models/index.js` (ahí se registran las asociaciones).
- Transacciones: `sequelize.transaction(async (transaction) => …)` en los services; los repositories
  reciben `{ transaction }` opcional (`OpcionesTx`).
- Los services lanzan `AppError` y subclases; `errorHandler` (último middleware) responde.
- Express 5 ya reenvía errores de handlers async: no usar try/catch para eso ni `express-async-handler`.
- Imports internos con extensión `.js` (ESM + NodeNext), aunque el archivo sea `.ts`.

## Base de datos — reglas que NO se negocian

- Nombres en español, snake_case, sin tildes ni ñ (tablas, columnas, enums, endpoints de dominio).
- **Borrado lógico en TODAS las tablas con `estado` SMALLINT: 1 = activo (default), -1 = inactivo.**
  Usar `ESTADO` de `constants/estado.ts`. Nunca `DELETE` ni `destroy()`: para "eliminar",
  `update({ estado: ESTADO.INACTIVO })`. Todos los modelos tienen `defaultScope` `estado = 1` (aplica
  en find, update y en los include) y el scope `'todos'` sin filtro (p. ej. para reactivar).
- Usuario eliminado = estado -1. Bloqueado = `bloqueado_hasta > now()` (`'infinity'` = indefinido).
  Pendiente de verificar = `correo_verificado_en IS NULL`. Miembro retirado = estado -1 + `fecha_retiro`.
- **Multitenant por hogar**: toda tabla de negocio tiene `hogar_id`. Toda consulta de negocio filtra
  por `hogar_id`. El `hogar_id` sale de la URL (`/hogares/:hogarId/...`) validado contra
  `miembros_hogar`, nunca del body. Las FKs compuestas `(hogar_id, id)` impiden mezclar hogares.
- Dinero en pesos enteros (`*_cop`, integer). Nunca float. Porcentajes en puntos básicos (5000 = 50 %).
- Gasto + su reparto (`gastos_reparto`) se crean en UNA transacción (`sequelize.transaction()`); la suma del
  reparto = `gastos.valor_cop`. El residuo de la división entera va al **miembro que pagó** (D-40). La
  lógica de reparto vive en `utils/reparto.ts` (funciones puras con pruebas en `tests/unit/`).
- `gastos_reparto` tiene UNIQUE `(gasto_id, usuario_id)` que incluye filas inactivas: al editar, actualizar
  la fila existente (valor y estado 1), nunca insertar otra; a quien ya no participa, estado -1.
- Saldos: modelo `VwSaldoMiembro` (vista `vw_saldos_miembros`; los saldos no se guardan). Permisos: modelo
  `VwPermisoMiembro` (vista `vw_permisos_miembro`, mismas condiciones que `fn_tiene_permiso`): tener el
  permiso = existe la fila. Las vistas son modelos de **solo lectura**: sin `defaultScope` y nunca se escriben.
- Correos siempre en minúsculas. Tokens (sesión, verificación) se guardan como hash, nunca en claro.
- **Sin SQL a mano**: nada de `sequelize.query`, `literal()` ni `sequelize.escape()` en `src/`. Agregaciones
  con `fn('sum', col(...))` + `group`; comparaciones con `Op`. Lo que no se pueda expresar así se calcula en
  TypeScript (p. ej. ordenar o acumular) o se agrega como vista en una migración y se lee con su modelo.
- **Hora de la base** (D-21) sin SQL: atributo `[fn('now'), 'ahoraDb']` en la misma consulta de la fila, o
  `tiempoRepository.ahora()` cuando no hay fila (p. ej. antes de un INSERT). Las comparaciones de tiempo
  se hacen en TypeScript contra esa hora. `bloqueado_hasta = 'infinity'` llega como `Infinity`.
- Actualizaciones "con fórmula" (contadores, ajustes): leer la fila con `lock: Transaction.LOCK.UPDATE`
  dentro de la transacción, calcular y escribir el valor final.
- RLS está activo SIN políticas en todas las tablas (bloquea la API pública de Supabase). La API se
  conecta con el usuario de la base y no le aplica. No crear políticas ni usar las llaves anon.
- Cambios de esquema: nueva migración SQL en `supabase/migrations/AAAAMMDDHHMMSS_descripcion.sql`
  (nunca editar una ya aplicada) y actualizar `docs/modelo-datos.md`.

## Convenciones de código

- Archivos: `kebab-case` con sufijo de capa (`gastos.service.ts`). Código e identificadores de
  dominio en español (`crearGasto`, `hogarId`); términos técnicos estándar en inglés si es lo común.
- Respuestas de error: `{ codigo, mensaje, detalles? }`. Rutas versionadas: `/api/v1`.
- Esquemas Zod SIEMPRE con `z.strictObject` (body y params); strings con `.max()` acorde a la base; montos
  con `.int().positive()`. Toda ruta con `:hogarId` lleva `autorizar('modulo.accion')` y `validate({ params })`.
  Query validada: leerla de `res.locals.query`, no de `req.query`.
- Commits: Conventional Commits en español (`feat(gastos): crear gasto con reparto`).
- Variables de entorno: agregar a `config/env.ts` (Zod) y a `.env.example`. `.env` nunca se sube.

## Estado actual (actualizar al cerrar cada tarea)

El avance se lleva en **[docs/plan-backend.md](docs/plan-backend.md)**: 7 fases y 24 puntos con marca
(✅ / 🟡 / ⬜) y la evidencia en archivos y endpoints. Es la única fuente del avance; no duplicarlo aquí.

Resumen al 2026-12-04: **93 % del MVP** (20 ✅, 1 🟡, 1 ⬜ de 22; pasaron a V2 la importación del Excel,
D-18, y la foto de la factura, D-46). Hechas: base, seguridad de sesión (incluidas verificación de correo y
recuperación de contraseña con códigos, D-52/D-53), hogares, catálogos, gastos con reparto, saldos y
liquidaciones, panel, eliminar cuenta y política de datos (D-50/D-51), pruebas automáticas (248), CI en verde
y endurecimiento para producción (D-49). Migraciones al día en Supabase (las 4, la última
`20261205021338_intentos_codigos`). Falta Brevo y el primer despliegue en Railway (7.3). Siguiente: push y recordatorios (6.2).

## Pruebas

- Las de integración corren contra un PostgreSQL de pruebas (`.env.test`, copiar de `.env.test.example`),
  **NUNCA contra Supabase**: el setup aborta si `DB_HOST` contiene "supabase" (D-45). Aplica las
  migraciones desde cero y limpia las tablas entre archivos (menos roles y permisos).
- Toda funcionalidad nueva lleva su suite en `tests/integration/<modulo>.test.ts` (usar `tests/helpers/`:
  `crearContexto`, `registrar`, `crearHogar`, `unir`, `crearGasto`…) y las funciones puras en `tests/unit/`.
- Fechas relativas a hoy con `hoyYManana()` para que el CI no falle cuando avance el calendario.

## Cómo trabajar en este repo

1. Antes de cambiar el esquema o una regla de arriba, pregúntame.
2. Al terminar una tarea: `npm run typecheck`, actualizar la marca y la evidencia del punto en
   `docs/plan-backend.md` (y el resumen de "Estado actual") y, si se tomó una decisión de diseño,
   agregarla a `docs/decisiones.md` (fecha, decisión, motivo).
3. Para consultar o modificar la base usa el MCP `supabase` (ver `.mcp.json`). Para DDL, crea primero
   el archivo de migración en el repo y luego aplícalo.
