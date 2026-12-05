import { vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

export type Respuesta = { s: number; j: any; h: Record<string, string> };
export type Cliente = (
  metodo: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  ruta: string,
  cuerpo?: unknown,
  token?: string,
  encabezados?: Record<string, string>,
) => Promise<Respuesta>;

/** Buzón en memoria de la app cargada (los correos que "envió" la API en esta suite). */
export type Buzon = typeof import('../../src/integrations/correo/memoria.js').buzon;

export type Contexto = { app: Express; api: Cliente; buzon: Buzon; cerrar: () => Promise<void> };

/**
 * Carga la app con variables de entorno propias de la suite (p. ej. AUTH_RATE_LIMIT_MAX=10 solo en la prueba
 * del 429). `config/env.ts` se valida al importarse, así que se reinician los módulos, se fijan las variables
 * y se importa de nuevo. `cerrar()` cierra la conexión y deja el entorno como estaba.
 */
export async function crearContexto(variables: Record<string, string | undefined> = {}): Promise<Contexto> {
  const anteriores = Object.fromEntries(Object.keys(variables).map((k) => [k, process.env[k]]));
  // undefined = quitar la variable (para probar los valores por defecto de env.ts).
  for (const [k, v] of Object.entries(variables)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.resetModules();
  const { crearApp } = await import('../../src/app.js');
  const { sequelize } = await import('../../src/db/sequelize.js');
  // Mismo registro de módulos que la app: es el buzón que usa su correo.service.
  const { buzon } = await import('../../src/integrations/correo/memoria.js');
  const app = crearApp();
  return {
    app,
    api: cliente(app),
    buzon,
    cerrar: async () => {
      await sequelize.close();
      for (const [k, v] of Object.entries(anteriores)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    },
  };
}

/** Cliente HTTP sobre la app (Supertest): devuelve { s: status, j: cuerpo JSON, h: encabezados }. */
export function cliente(app: Express): Cliente {
  return async (metodo, ruta, cuerpo, token, encabezados = {}) => {
    const url = '/api/v1' + ruta;
    let r = metodo === 'GET' ? request(app).get(url) : metodo === 'POST' ? request(app).post(url) : metodo === 'PATCH' ? request(app).patch(url) : request(app).delete(url);
    if (token) r = r.set('authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries(encabezados)) r = r.set(k, v);
    if (typeof cuerpo === 'string') r = r.set('content-type', 'application/json').send(cuerpo);
    else if (cuerpo !== undefined) r = r.send(cuerpo as object);
    const res = await r;
    return { s: res.status, j: res.body, h: res.headers as Record<string, string> };
  };
}
