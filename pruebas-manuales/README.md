# Pruebas manuales (provisionales)

Baterías de prueba de punta a punta usadas hasta ahora (≈ 170 casos). Son la base para migrarlas a
Vitest + Supertest (punto 7.1 de `docs/plan-backend.md`); cuando eso exista, esta carpeta se elimina.

**Ojo:** corren contra la base real de Supabase y crean datos de prueba (`prueba.*@casaenorden.test`).
Al terminar, inactivarlos (`estado = -1`). No forman parte del build (`tsconfig` solo incluye `src/`).

## Cómo correrlas

Levantar un servidor de prueba en otro puerto, con límites altos:

```bash
PORT=3001 AUTH_RATE_LIMIT_MAX=1000 MAX_MEMBRESIAS_POR_USUARIO=2 node --env-file=.env --import tsx src/server.ts
```

| Archivo | Qué prueba | Cómo se corre |
|---|---|---|
| `prueba-auth.mjs` | Registro, login, /yo, refresh, logout, logout-todo, bloqueo por intentos | `API_URL=http://localhost:3001/api/v1/auth node pruebas-manuales/prueba-auth.mjs` |
| `prueba-rotacion.mjs` | Refresh en paralelo, gracia, reutilización a los 30 s, sesión cerrada | igual que auth (tarda ~35 s) |
| `prueba-hogares.mjs` | Hogares, invitaciones, unirse, miembros, porcentajes | `API=http://localhost:3001/api/v1 node pruebas-manuales/prueba-hogares.mjs` |
| `prueba-estados.ts` | Reglas de estado (pendiente, bloqueo indefinido, eliminado) | copiar a `src/` y correr con `node --env-file=.env --import tsx src/<archivo>` (usan los modelos) |
| `prueba-seguridad.ts` | Correcciones C1–C11 (requiere `MAX_MEMBRESIAS_POR_USUARIO=2` en el servidor) | igual que estados |
| `prueba-catalogos.ts` | Categorías y servicios recurrentes | igual que estados |
| `prueba-saldos.ts` | Saldos, transferencias sugeridas (2 y 3 miembros), saldo mensual, liquidaciones (advertencia, anular, permisos) | igual que estados |
| `prueba-gastos.ts` | Gastos: reparto IGUAL/PERSONALIZADO/manual, servicio por periodo, permisos de edición, UNIQUE del reparto, saldos, listado | igual que estados |

Las pruebas **unitarias** (funciones puras) ya están en Vitest: `npm test` (carpeta `tests/unit/`).
