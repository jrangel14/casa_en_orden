# Casa en Orden — Backend (API)

API de la app móvil Casa en Orden: gastos compartidos del hogar (servicios y mercado), saldos en tiempo
real y liquidaciones. Node.js + Express 5 + TypeScript + Sequelize sobre PostgreSQL (Supabase).

Contexto, reglas y arquitectura: [CLAUDE.md](CLAUDE.md) y [docs/](docs/).

## Requisitos

- Node.js 26 y npm (no usar pnpm ni yarn)
- Docker (solo para las pruebas de integración)

## Desarrollo

```bash
npm install
cp .env.example .env      # completar con los datos de la base y los secretos
npm run dev               # http://localhost:3000/api/v1 — GET /salud responde { estado: "ok" }
```

## Pruebas

Las pruebas de integración usan un **PostgreSQL 17 local y desechable**, nunca Supabase (si `DB_HOST`
contiene "supabase", las pruebas se abortan). La base se crea desde `supabase/migrations/` en cada corrida.

```bash
cp .env.test.example .env.test    # una sola vez (valores locales y secretos de prueba)
docker compose -f docker-compose.test.yml up -d && npm test
```

| Comando | Qué corre |
|---|---|
| `npm test` | Todo: unitarias (`tests/unit/`) + integración con Supertest (`tests/integration/`) |
| `npm run test:unit` | Solo las unitarias (no necesitan base) |
| `npm run test:watch` | Vitest en modo watch |

Para apagar la base de pruebas: `docker compose -f docker-compose.test.yml down` (los datos viven en
memoria y se descartan).

## CI

`.github/workflows/ci.yml` corre en cada pull request y push a `develop` y `main` (job `ci`):
`npm ci` → `npm run typecheck` → `npm audit --audit-level=high --omit=dev` → `npm test`, con un
servicio `postgres:17` y secretos de prueba generados en la propia corrida.

## Despliegue

Railway (plan Hobby), con el `Dockerfile` y `railway.json` de la raíz: se despliega desde `main` cuando el
`ci` pasa. Variables, primer despliegue, logs y rollback en [docs/despliegue.md](docs/despliegue.md).

```bash
docker build -t casa-en-orden-api .
docker run --rm --env-file .env -e NODE_ENV=production -e PORT=8080 \n  -e CORREO_PROVEEDOR=brevo -e BREVO_API_KEY=clave-falsa -e CORREO_REMITENTE=pruebas@ejemplo.com \n  -p 8080:8080 casa-en-orden-api
```
