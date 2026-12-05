# Plan del backend (MVP) — avance

Fuente única del avance del backend. Actualizar la marca y la evidencia al cerrar cada tarea.

**Marcas:** ✅ Hecho (existe y se probó) · 🟡 Parcial (se indica qué falta) · ⬜ Pendiente ·
➖ Fuera del MVP (no cuenta en el avance).
Las marcas se basan en archivos y endpoints reales de `src/`, `supabase/migrations`, pruebas y CI, no en
lo que diga otro documento.

**Última revisión:** 2026-12-04 · **Avance: 20,5 de 22 puntos del MVP (93 %)** — 20 ✅, 1 🟡, 1 ⬜, 2 ➖ (🟡 = ½ punto).

> **Sobre "se probó":** los puntos ✅ tienen pruebas automáticas: `npm test` corre las unitarias
> (`tests/unit/`) y las de integración con Supertest (`tests/integration/`: auth, rotación, estados,
> seguridad, hogares, catálogos, gastos, saldos y liquidaciones) contra un PostgreSQL de pruebas que se
> crea desde las migraciones (nunca Supabase, D-45). El workflow `ci` las corre en cada PR.

## Relación con los sprints del producto

El plan por sprints de [contexto-proyecto.md](contexto-proyecto.md) se corresponde con estas fases:

| Sprint (producto) | Fases y puntos del backend |
|---|---|
| 0. Preparación | 1.1–1.3, 7.2 |
| 1. Cuentas y hogar | 2.1–2.3, 3.1–3.3 |
| 2. Gastos | 4.1–4.2, 5.1–5.2 |
| 3. Balance y recordatorios | 5.3–5.4, 6.2 (6.1 pasó a V2, D-18) |
| 4. Panel y publicación | 5.5, 7.3–7.4 |
| Requisitos de tiendas y Ley 1581 | 2.4–2.5 |
| Transversal | 7.1 |

## Fase 1 — Base

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 1.1 | Estructura por capas, env con Zod, logger, manejo de errores | ✅ | `routes → controllers → services → repositories`; `config/env.ts` (Zod, la API no arranca con variables inválidas); `config/logger.ts` (pino + pino-pretty en desarrollo, redact); `errors/app-error.ts` + `middlewares/error-handler.middleware.ts` (400 `VALIDACION`/`JSON_INVALIDO`, 413, 500 genérico). Probado |
| 1.2 | Conexión a Supabase con Sequelize y modelos de las 18 tablas | ✅ | `db/sequelize.ts` (conecta al arrancar con `authenticate()`); 18 modelos en `src/models/` + asociaciones en `models/index.ts`; `defaultScope estado = 1` verificado en find, update e include. Vistas como modelos de solo lectura (`VwSaldoMiembro`, `VwPermisoMiembro`); **sin SQL a mano** en `src/` (ni `sequelize.query` ni `literal()`, D-44) |
| 1.3 | Migraciones SQL versionadas en `supabase/migrations` | ✅ | `20261128034849_modelo_inicial_mvp.sql`, `20261130234832_estado_numerico.sql`, `20261205021334_eliminar_cuenta_politica_datos.sql` y `20261205021338_intentos_codigos.sql` (las dos últimas aplicadas el 2026-12-04), idénticas sentencia por sentencia a `supabase_migrations.schema_migrations`, versionadas en Git (repositorio `jrangel14/casa_en_orden` en GitHub, ramas `main`, `develop` y `feat/camilodevelopv1`) |

## Fase 2 — Seguridad

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 2.1 | Registro, login, refresh con rotación, logout, logout-todo, /yo | ✅ | `POST /auth/registro`, `/login`, `/refresh`, `/logout`, `/logout-todo`, `GET /auth/yo` (`auth.routes.ts`, `auth.service.ts`). Rotación atómica y período de gracia probados con refresh en paralelo |
| 2.2 | Middlewares autenticar y autorizar | ✅ | `autenticar.middleware.ts` (JWT HS256); `autorizar.middleware.ts` → `permisos.repository.ts`, que cuenta filas del modelo `VwPermisoMiembro` (vista `vw_permisos_miembro`, mismas condiciones que `fn_tiene_permiso`; D-44). Usado en todas las rutas con `:hogarId` (403 si no es miembro o no tiene el permiso) |
| 2.3 | Rate limit, bloqueo por intentos, redact de logs, esquemas estrictos | ✅ | `limitar-peticiones.middleware.ts` (login, registro, refresh, crear hogar, unirse, invitaciones); bloqueo 5 intentos → 423; `redact` en `logger.ts`; todos los esquemas `z.strictObject`. Auditoría de seguridad C1–C12 aplicada |
| 2.4 | Verificación de correo y recuperación de contraseña | ✅ | Códigos de 6 dígitos (D-52): `POST /auth/verificar-correo`, `/auth/reenviar-verificacion`, `/auth/olvide-contrasena` (siempre 202, envío en segundo plano) y `/auth/restablecer-contrasena` (revoca sesiones, quita el bloqueo temporal); HMAC por fila comparado en tiempo constante, 5 intentos, 24 h / 15 min, límite por cuenta y por IP (`codigos.service.ts`, `codigos.repository.ts`). El registro envía el código y el perfil trae `correoVerificado`. Correo detrás de una interfaz: consola, Brevo y buzón en memoria para pruebas (`integrations/correo/`, `correo.service.ts`, D-53). Migración `20261205021338_intentos_codigos.sql` (aplicada en Supabase el 2026-12-04). Probado en `tests/integration/codigos.test.ts` (19 casos) y `tests/unit/correo.test.ts`. **Falta fuera del código:** cuenta y dominio en Brevo |
| 2.5 | Eliminar cuenta (requisito de Apple) y aceptación de la política de datos (Ley 1581) | ✅ | `DELETE /usuarios/yo` con la contraseña (mismas reglas de bloqueo que el login; 409 `DEBE_TRANSFERIR_PROPIEDAD` si es propietario de un hogar con más miembros): en una transacción retira de los hogares, cierra los que quedan sin miembros, revoca invitaciones y sesiones y anonimiza usuario y perfil sin tocar gastos ni saldos (`usuarios.service.ts`, D-50). `POST /hogares/:hogarId/transferir-propiedad`. `GET /usuarios/yo/datos` exporta los datos personales. `autenticar` corta al instante a una cuenta eliminada o bloqueada. Registro con `aceptaPoliticaDatos` y versión + fecha guardadas (D-51). Migración `20261205021334_eliminar_cuenta_politica_datos.sql` (aplicada en Supabase el 2026-12-04). Probado en `tests/integration/cuenta.test.ts` (22 casos). **Pendiente fuera del código:** el texto de la política antes de la meta B |

## Fase 3 — Hogar

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 3.1 | Hogares: crear con categorías por defecto, listar, ver, editar | ✅ | `POST /hogares` (propietario 100 % + 7 categorías + hogar predeterminado), `GET /hogares`, `GET` y `PATCH /hogares/:hogarId`; cupo `MAX_HOGARES_PROPIOS` probado con creaciones simultáneas |
| 3.2 | Invitaciones y unirse con código | ✅ | `POST`/`GET`/`DELETE /hogares/:hogarId/invitaciones`, `POST /hogares/unirse` (`FOR UPDATE`, mismo código a la vez → 200 y 409); visibilidad por rol (D-32) |
| 3.3 | Gestión de miembros: rol, porcentaje, retirar, salir | ✅ | `PATCH`/`DELETE /hogares/:hogarId/miembros/:usuarioId`, `POST /hogares/:hogarId/salir`; porcentajes siempre suman 10000 (IGUAL y PERSONALIZADO); reingreso reactiva la fila |

## Fase 4 — Catálogos

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 4.1 | Categorías: listar, crear o reactivar, editar, inactivar | ✅ | `GET`/`POST /hogares/:hogarId/categorias`, `PATCH`/`DELETE …/:categoriaId`; reactivación por nombre (200), 409 si la usa un servicio activo |
| 4.2 | Servicios recurrentes con vencimiento y estado pagado por periodo | ✅ | `GET`/`POST /hogares/:hogarId/servicios-recurrentes`, `PATCH`/`DELETE …/:servicioId`; `utils/fechas.ts` (funciones puras, pruebas en `tests/unit/fechas.test.ts`). "Pagado" se alimenta de los gastos de 5.1 |

## Fase 5 — Dinero (núcleo del MVP)

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 5.1 | Gastos: crear con reparto en una transacción, listar por periodo y filtros, editar, inactivar | ✅ | `POST`/`GET /hogares/:hogarId/gastos`, `GET`/`PATCH`/`DELETE …/:gastoId` (`gastos.routes.ts`, `gastos.service.ts`, `gastos.repository.ts`). Reparto IGUAL/PERSONALIZADO/manual con residuo al pagador (`utils/reparto.ts`, 16 pruebas unitarias); un gasto por servicio y periodo; `puedeEditarGasto`; edición que respeta el UNIQUE del reparto; listado con filtros, paginación y totales por categoría. Probado en `tests/integration/gastos.test.ts`, incluido el efecto en `vw_saldos_miembros`. La foto de factura es 5.2 |
| 5.2 | Foto de factura en Supabase Storage | ➖ | **Fuera del MVP** (D-46): pasa a V2. Se agregará con una migración nueva (ruta multipart propia, subida a Storage y `factura_url`) sin afectar los gastos existentes |
| 5.3 | Saldos por miembro (`vw_saldos_miembros`), mensual y acumulado | ✅ | `GET /hogares/:hogarId/saldos` (vista + `transferenciasSugeridas` voraz de `utils/liquidacion.ts` + `resumen` con `utils/moneda.ts`) y `GET …/saldos/mensual` (5 consultas fijas con modelos Sequelize en `saldos.repository.ts`, sin SQL a mano, D-44: movimiento por mes y acumulado; 6 meses por defecto, máx. 24). Probado en `tests/integration/saldos-liquidaciones.test.ts` con 2 y 3 miembros |
| 5.4 | Liquidaciones: registrar, listar, anular | ✅ | `POST`/`GET /hogares/:hogarId/liquidaciones`, `DELETE …/:liquidacionId` (`liquidaciones.service.ts`): advertencia si el pago supera la deuda, permisos (paga/recibe o `miembros.gestionar`; anular con `liquidaciones.eliminar` o si la registró), auditoría. Probado en `tests/integration/saldos-liquidaciones.test.ts` |
| 5.5 | Resumen o panel: totales por categoría y por mes, tendencia de servicios | ✅ | `GET /hogares/:hogarId/panel?mes=AAAA-MM` con `reportes.ver` (`panel.routes.ts`, `panel.service.ts`, `panel.repository.ts`; D-47): `totalMesCop`, `totalMesAnteriorCop` y `variacionBps`; `porCategoria` de mayor a menor con `porcentajeBps` que suman 10000 (`utils/porcentajes.ts`, residuo mayor, pruebas unitarias); `serviciosPorPagar` (sin pago y vencen en ≤ 7 días o ya vencieron, reutiliza `serviciosService.listar`); `miSaldo` del usuario (`saldosRepository.porMiembro`, con texto en COP); `ultimosGastos` (5 del mes). Probado en `tests/integration/panel.test.ts` (hogar vacío, 2 miembros, mes anterior, servicio vencido, LECTOR, otro hogar → 403, validaciones). La tendencia por servicio a varios meses ya la cubren `/saldos/mensual` y el listado de gastos por periodo |

## Fase 6 — Datos y avisos

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 6.1 | Importación del Excel `Control_Servicios_Hogar.xlsx` | ➖ | **Fuera del MVP** (D-18): pasa a V2. Se arranca con saldo cero (liquidando antes) o con un gasto de "saldo inicial" |
| 6.2 | Registro de dispositivos push y job de recordatorios de vencimiento | ⬜ | Solo los modelos `DispositivoPush` y `NotificacionEnviada`, y `utils/fechas.ts` listo para el job. **Falta:** endpoints de dispositivos, el job (`src/jobs/`) y la integración con Expo Push |

## Fase 7 — Calidad y despliegue

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 7.1 | Pruebas automáticas (Vitest + Supertest) de auth, hogares, gastos y saldos | ✅ | `npm test` = **248 pruebas en verde** (~40 s): proyecto `unit` (63, `tests/unit/`) y proyecto `integracion` (185, `tests/integration/`: `auth`, `rotacion`, `estados`, `seguridad`, `hogares`, `catalogos`, `gastos`, `saldos-liquidaciones`, `panel`, `produccion`, `cuenta`, `codigos`), migradas de las baterías manuales (eliminadas). Contra PostgreSQL 17 desechable (`docker-compose.test.yml`), nunca Supabase (D-45); `tests/setup/` aplica las migraciones y limpia entre archivos; `tests/helpers/` registra usuarios, crea hogares, une miembros y crea servicios y gastos |
| 7.2 | GitHub Actions: typecheck, pruebas, npm audit | ✅ | `.github/workflows/ci.yml`, job `ci` en PR y push a `develop` y `main`: Node 26 + caché de npm, `npm ci`, servicio `postgres:17` con healthcheck, secretos de prueba generados en la corrida, `typecheck` → `npm audit --audit-level=high --omit=dev` → `npm test`. `npm audit fix` subió `cross-spawn` (crítica); quedan 2 moderadas en `uuid` (vía Sequelize), que no frenan el job. En verde el 2026-12-01 en el PR #1 y en el push a `main`. Recomendado: exigir el check `ci` en la protección de `develop` y `main` |
| 7.3 | Dockerfile y despliegue en Railway, con secretos fuera del código | 🟡 | `Dockerfile` multi-etapa (`node:26-slim`; final con `NODE_ENV=production`, `npm ci --omit=dev`, solo `dist/`, usuario `node`), `.dockerignore` (sin `.env*`, tests ni docs), `railway.json` (build por Dockerfile, healthcheck `/api/v1/salud`, reinicio `ON_FAILURE`), `PORT` validado en `env.ts`, migraciones fuera del arranque; guía en `docs/despliegue.md` (variables, despliegue desde `main` con *Wait for CI*, logs, rollback) (D-48). **Probado en local** el 2026-12-04 con `docker build` y `docker run --env-file .env -e NODE_ENV=production`: imagen de 412 MB, corre como `node`, sin devDependencies ni `.env` dentro, conecta a Supabase, `/salud` → `{ estado, baseDatos }`, logs JSON sin SQL, apagado ordenado con `docker stop` (código 0). **Falta:** el primer despliegue en Railway |
| 7.4 | CORS restringido y /salud reducida en producción | ✅ | `CORS_ORIGENES` (lista blanca; vacía en producción, localhost y Expo web en desarrollo) con 403 `ORIGEN_NO_PERMITIDO` para un Origin no permitido y paso libre sin Origin (`cors.middleware.ts`, `utils/entorno.ts`); `TRUST_PROXY` 1 en producción y 0 en local; `redact` de los errores de Sequelize en `logger.ts` (D-49). Probado en `tests/integration/produccion.test.ts` (CORS, preflight, `/salud` reducida, helmet, rate limit, `TRUST_PROXY`, SQL apagado, logs sin datos personales) y `tests/unit/entorno.test.ts`, y en el contenedor local |

## Resumen

| Fase | ✅ | 🟡 | ⬜ | ➖ |
|---|:-:|:-:|:-:|:-:|
| 1. Base | 3 | 0 | 0 | 0 |
| 2. Seguridad | 5 | 0 | 0 | 0 |
| 3. Hogar | 3 | 0 | 0 | 0 |
| 4. Catálogos | 2 | 0 | 0 | 0 |
| 5. Dinero | 4 | 0 | 0 | 1 |
| 6. Datos y avisos | 0 | 0 | 1 | 1 |
| 7. Calidad y despliegue | 3 | 1 | 0 | 0 |
| **Total (24; 22 del MVP)** | **20** | **1** | **1** | **2** |

**Avance del MVP:** (20 + 1 × ½) / 22 = 20,5 / 22 = **93 %** (95 % con el primer despliegue en Railway).

## Siguientes pasos recomendados

1. **6.2 Push y recordatorios de vencimiento**: el último punto funcional del núcleo (`utils/fechas.ts` y
   los modelos ya existen).
2. **7.3**: configurar Brevo y hacer el primer despliegue en Railway siguiendo `docs/despliegue.md` (las
   migraciones que usa el código ya están aplicadas en Supabase).
3. Marcar el check `ci` como obligatorio en la protección de `develop` y `main`.
4. Limpiar de Supabase los datos que dejaron las baterías manuales (correos `prueba.*@casaenorden.test`):
   desde ahora las pruebas nunca tocan Supabase.
