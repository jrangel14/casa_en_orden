# Plan del backend (MVP) — avance

Fuente única del avance del backend. Actualizar la marca y la evidencia al cerrar cada tarea.

**Marcas:** ✅ Hecho (existe y se probó) · 🟡 Parcial (se indica qué falta) · ⬜ Pendiente ·
➖ Fuera del MVP (no cuenta en el avance).
Las marcas se basan en archivos y endpoints reales de `src/`, `supabase/migrations`, pruebas y CI, no en
lo que diga otro documento.

**Última revisión:** 2026-12-01 · **Avance: 15 de 23 puntos del MVP (65 %)** — 14 ✅, 2 🟡, 7 ⬜, 1 ➖ (🟡 = ½ punto).

> **Sobre "se probó":** los puntos ✅ se probaron de punta a punta contra la API corriendo y la base real
> (baterías de auth, rotación, hogares, estados, seguridad, catálogos, gastos y saldos, guardadas en
> `pruebas-manuales/`), pero se corren a mano. Las funciones puras sí tienen pruebas automáticas
> (`npm test`). Mientras 7.1 no esté completo, no hay pruebas de integración automáticas.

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
| 1.3 | Migraciones SQL versionadas en `supabase/migrations` | ✅ | `20261128034849_modelo_inicial_mvp.sql` y `20261130234832_estado_numerico.sql`, idénticas sentencia por sentencia a `supabase_migrations.schema_migrations`, versionadas en Git (repositorio `jrangel14/casa_en_orden` en GitHub, ramas `main`, `develop` y `feat/camilodevelopv1`) |

## Fase 2 — Seguridad

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 2.1 | Registro, login, refresh con rotación, logout, logout-todo, /yo | ✅ | `POST /auth/registro`, `/login`, `/refresh`, `/logout`, `/logout-todo`, `GET /auth/yo` (`auth.routes.ts`, `auth.service.ts`). Rotación atómica y período de gracia probados con refresh en paralelo |
| 2.2 | Middlewares autenticar y autorizar (`fn_tiene_permiso`) | ✅ | `autenticar.middleware.ts` (JWT HS256); `autorizar.middleware.ts` → `permisos.repository.ts` (`SELECT fn_tiene_permiso(...)`). Usado en todas las rutas con `:hogarId` |
| 2.3 | Rate limit, bloqueo por intentos, redact de logs, esquemas estrictos | ✅ | `limitar-peticiones.middleware.ts` (login, registro, refresh, crear hogar, unirse, invitaciones); bloqueo 5 intentos → 423; `redact` en `logger.ts`; todos los esquemas `z.strictObject`. Auditoría de seguridad C1–C12 aplicada |
| 2.4 | Verificación de correo y recuperación de contraseña | ⬜ | Solo hay base: modelo `TokenVerificacion` y `hashToken()` en `utils/tokens.ts`. **Falta:** endpoints, generación y consumo de tokens, y proveedor de correo |
| 2.5 | Eliminar cuenta (requisito de Apple) y aceptación de la política de datos (Ley 1581) | ⬜ | **Falta:** endpoint de eliminación (estado -1, revocar sesiones, salir de hogares) y registro de versión/fecha de aceptación de la política (requiere decidir dónde guardarla: hoy no hay columna) |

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
| 5.1 | Gastos: crear con reparto en una transacción, listar por periodo y filtros, editar, inactivar | ✅ | `POST`/`GET /hogares/:hogarId/gastos`, `GET`/`PATCH`/`DELETE …/:gastoId` (`gastos.routes.ts`, `gastos.service.ts`, `gastos.repository.ts`). Reparto IGUAL/PERSONALIZADO/manual con residuo al pagador (`utils/reparto.ts`, 16 pruebas unitarias); un gasto por servicio y periodo; `puedeEditarGasto`; edición que respeta el UNIQUE del reparto; listado con filtros, paginación y totales por categoría. Probado (47 casos en `pruebas-manuales/prueba-gastos.ts`), incluido el efecto en `vw_saldos_miembros`. La foto de factura es 5.2 |
| 5.2 | Foto de factura en Supabase Storage | ⬜ | **Falta:** ruta multipart propia (fuera de `express.json`), subida a Storage y `factura_url` |
| 5.3 | Saldos por miembro (`vw_saldos_miembros`), mensual y acumulado | ✅ | `GET /hogares/:hogarId/saldos` (vista + `transferenciasSugeridas` voraz de `utils/liquidacion.ts` + `resumen` con `utils/moneda.ts`) y `GET …/saldos/mensual` (una consulta SQL en `saldos.repository.ts`: movimiento por mes y acumulado; 6 meses por defecto, máx. 24). Probado en `pruebas-manuales/prueba-saldos.ts` con 2 y 3 miembros |
| 5.4 | Liquidaciones: registrar, listar, anular | ✅ | `POST`/`GET /hogares/:hogarId/liquidaciones`, `DELETE …/:liquidacionId` (`liquidaciones.service.ts`): advertencia si el pago supera la deuda, permisos (paga/recibe o `miembros.gestionar`; anular con `liquidaciones.eliminar` o si la registró), auditoría. Probado (40 casos en total con 5.3) |
| 5.5 | Resumen o panel: totales por categoría y por mes, tendencia de servicios | ⬜ | **Falta:** el módulo. Ya existen piezas: totales por categoría en el listado de gastos y movimiento mensual en `/saldos/mensual` |

## Fase 6 — Datos y avisos

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 6.1 | Importación del Excel `Control_Servicios_Hogar.xlsx` | ➖ | **Fuera del MVP** (D-18): pasa a V2. Se arranca con saldo cero (liquidando antes) o con un gasto de "saldo inicial" |
| 6.2 | Registro de dispositivos push y job de recordatorios de vencimiento | ⬜ | Solo los modelos `DispositivoPush` y `NotificacionEnviada`, y `utils/fechas.ts` listo para el job. **Falta:** endpoints de dispositivos, el job (`src/jobs/`) y la integración con Expo Push |

## Fase 7 — Calidad y despliegue

| # | Punto | Marca | Evidencia / qué falta |
|---|---|:-:|---|
| 7.1 | Pruebas automáticas (Vitest + Supertest) de auth, hogares, gastos y saldos | 🟡 | Vitest instalado; `npm test` corre `tests/unit/` (43 pruebas de `reparto.ts`, `fechas.ts`, `liquidacion.ts` y `moneda.ts`). **Falta:** pruebas de integración con Supertest (auth, hogares, gastos, saldos). Las baterías manuales (≈ 255 casos) están en `pruebas-manuales/` como base para migrarlas |
| 7.2 | GitHub Actions: typecheck, pruebas, npm audit | ⬜ | Ya hay repositorio en GitHub, pero no `.github/workflows/`. `npm audit` hoy reporta 2 vulnerabilidades moderadas en `uuid` (vía Sequelize) |
| 7.3 | Dockerfile y despliegue en Azure Container Apps, con secretos fuera del código | ⬜ | No hay `Dockerfile`. Los secretos están en `.env` (ignorado por `.gitignore`); `npm run build` y `npm start` funcionan |
| 7.4 | CORS restringido y /salud reducida en producción | 🟡 | `/salud` ya responde solo `{ estado, baseDatos }` con `NODE_ENV=production` (`salud.service.ts`, probado). **Falta:** CORS sigue con `CORS_ORIGIN=*` (`app.ts`, `env.ts`) |

## Resumen

| Fase | ✅ | 🟡 | ⬜ | ➖ |
|---|:-:|:-:|:-:|:-:|
| 1. Base | 3 | 0 | 0 | 0 |
| 2. Seguridad | 3 | 0 | 2 | 0 |
| 3. Hogar | 3 | 0 | 0 | 0 |
| 4. Catálogos | 2 | 0 | 0 | 0 |
| 5. Dinero | 3 | 0 | 2 | 0 |
| 6. Datos y avisos | 0 | 0 | 1 | 1 |
| 7. Calidad y despliegue | 0 | 2 | 2 | 0 |
| **Total (24; 23 del MVP)** | **14** | **2** | **7** | **1** |

**Avance del MVP:** (14 + 2 × ½) / 23 = 15 / 23 = **65 %**.

## Siguientes pasos recomendados

1. **7.2 GitHub Actions** (typecheck + `npm test` + `npm audit` en cada PR): ya hay repositorio y pruebas
   unitarias; es poco trabajo y protege lo hecho.
2. **5.2 Foto de factura** y **5.5 Panel**: completan el núcleo de dinero de la app.
3. **7.1 Supertest**: migrar las baterías de `pruebas-manuales/` a pruebas de integración contra una base
   de pruebas aparte (pendiente "Limpiar los datos de prueba de Supabase…").
