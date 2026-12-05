# syntax=docker/dockerfile:1
# Imagen de producción de la API (Railway). Debian slim y no alpine: argon2 trae binarios para glibc.

# ── Etapa 1: compilar TypeScript ────────────────────────────────────────────────
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ── Etapa 2: solo lo necesario para correr ──────────────────────────────────────
FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist

# Usuario sin privilegios (viene en la imagen oficial). Los archivos quedan de root: solo lectura para la app.
USER node
# Railway asigna PORT; 3000 es el valor por defecto de config/env.ts.
EXPOSE 3000
# Node directamente (no npm): recibe SIGTERM y cierra en orden (server.ts). Las migraciones NO se corren aquí.
CMD ["node", "dist/server.js"]
