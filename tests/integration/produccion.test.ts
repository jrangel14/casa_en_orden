import { Writable } from 'node:stream';
import { pino } from 'pino';
import { UniqueConstraintError } from 'sequelize';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Contexto } from '../helpers/contexto.js';

describe('CORS con lista blanca (desarrollo: localhost y Expo web)', () => {
  let ctx: Contexto;
  beforeAll(async () => {
    ctx = await crearContexto();
  });
  afterAll(() => ctx.cerrar());

  it('sin Origin (app nativa, curl, healthcheck) → pasa, sin cabeceras CORS', async () => {
    const r = await ctx.api('GET', '/salud');
    expect(r.s).toBe(200);
    expect(r.h['access-control-allow-origin']).toBeUndefined();
  });

  it('Origin permitido (Expo web) → pasa y lo devuelve en Access-Control-Allow-Origin', async () => {
    const r = await ctx.api('GET', '/salud', undefined, undefined, { origin: 'http://localhost:8081' });
    expect(r.s).toBe(200);
    expect(r.h['access-control-allow-origin']).toBe('http://localhost:8081');
  });

  it('Origin no permitido → 403 ORIGEN_NO_PERMITIDO con el formato de errores, sin cabeceras CORS', async () => {
    const r = await ctx.api('POST', '/auth/login', { correo: 'x@y.co', contrasena: 'Clave1234' }, undefined, { origin: 'https://atacante.example' });
    expect(r.s).toBe(403);
    expect(r.j).toEqual({ codigo: 'ORIGEN_NO_PERMITIDO', mensaje: 'Origen no permitido' });
    expect(r.h['access-control-allow-origin']).toBeUndefined();
  });

  it('preflight OPTIONS: permitido → 204 con métodos; no permitido → 403', async () => {
    const { default: request } = await import('supertest');
    const ok = await request(ctx.app)
      .options('/api/v1/auth/login')
      .set('origin', 'http://localhost:19006')
      .set('access-control-request-method', 'POST');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:19006');
    expect(ok.headers['access-control-allow-methods']).toContain('POST');
    const malo = await request(ctx.app)
      .options('/api/v1/auth/login')
      .set('origin', 'http://localhost:9999')
      .set('access-control-request-method', 'POST');
    expect(malo.status).toBe(403);
  });
});

describe('modo producción (NODE_ENV=production)', () => {
  let ctx: Contexto;
  beforeAll(async () => {
    // TRUST_PROXY sin definir: debe tomar 1 por defecto en producción.
    // Producción exige Brevo (D-53): credenciales falsas; con Vitest el correo siempre va al buzón en memoria.
    ctx = await crearContexto({
      NODE_ENV: 'production',
      TRUST_PROXY: undefined,
      CORREO_PROVEEDOR: 'brevo',
      BREVO_API_KEY: 'clave-falsa-de-pruebas',
      CORREO_REMITENTE: 'no-responder@casaenorden.test',
    });
  });
  afterAll(() => ctx.cerrar());

  it('/salud responde solo { estado, baseDatos }', async () => {
    const r = await ctx.api('GET', '/salud');
    expect(r.s).toBe(200);
    expect(r.j).toEqual({ estado: 'ok', baseDatos: 'conectada' });
  });

  it('helmet activo: nosniff, HSTS, frameguard y sin X-Powered-By', async () => {
    const r = await ctx.api('GET', '/salud');
    expect(r.h['x-content-type-options']).toBe('nosniff');
    expect(r.h['strict-transport-security']).toContain('max-age=');
    expect(r.h['x-frame-options']).toBe('SAMEORIGIN');
    expect(r.h['x-powered-by']).toBeUndefined();
  });

  it('rate limit activo en /auth/login', async () => {
    const r = await ctx.api('POST', '/auth/login', {});
    expect(r.h['ratelimit-policy']).toBeTruthy();
  });

  it('CORS_ORIGENES sin definir: ningún origen web (localhost incluido) → 403; sin Origin pasa', async () => {
    expect((await ctx.api('GET', '/salud', undefined, undefined, { origin: 'http://localhost:8081' })).s).toBe(403);
    expect((await ctx.api('GET', '/salud')).s).toBe(200);
  });

  it('TRUST_PROXY = 1 por defecto, SQL apagado y logger en nivel info', async () => {
    const { env } = await import('../../src/config/env.js');
    const { logger } = await import('../../src/config/logger.js');
    const { sequelize } = await import('../../src/db/sequelize.js');
    expect(env.TRUST_PROXY).toBe(1);
    expect(ctx.app.get('trust proxy fn')('10.0.0.1', 0)).toBe(true); // confía en el primer salto
    expect(sequelize.options.logging).toBe(false);
    expect(logger.level).toBe('info');
  });

  it('aunque el entorno sea producción con Brevo, bajo Vitest el correo va al buzón en memoria', async () => {
    const { correoService } = await import('../../src/services/correo.service.js');
    expect(correoService.proveedor).toBe('memoria');
  });

  it('los errores de Sequelize no escriben SQL, parámetros ni el detalle de Postgres en el log', async () => {
    const { REDACT } = await import('../../src/config/logger.js');
    let salida = '';
    const destino = new Writable({ write: (trozo, _c, listo) => ((salida += trozo), listo()) });
    const log = pino({ redact: REDACT }, destino);
    const parent = Object.assign(new Error('duplicate key value violates unique constraint "usuarios_correo_key"'), {
      detail: 'Key (correo)=(ana@correo.co) already exists.',
      sql: `INSERT INTO usuarios (correo) VALUES ('ana@correo.co')`,
      parameters: ['ana@correo.co'],
    });
    const err = new UniqueConstraintError({ parent: parent as any, fields: { correo: 'ana@correo.co' } });
    (err as any).sql = parent.sql;
    log.error({ err }, 'Error no controlado');
    expect(salida).not.toContain('ana@correo.co');
    expect(salida).toContain('SequelizeUniqueConstraintError');
    expect(salida).toContain('[OCULTO]');
  });
});
