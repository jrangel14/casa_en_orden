import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { CONTRASENA, correoPrueba } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

describe('auth: registro, login, /yo, refresh, logout y bloqueo', () => {
  let ctx: Contexto;
  let api: Cliente;
  const correo = correoPrueba('Auth').replace('prueba.', 'Prueba.'); // con mayúsculas a propósito
  let reg: any;
  let log: any;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
  });
  afterAll(() => ctx.cerrar());

  it('la API responde y la base tiene las migraciones', async () => {
    const r = await api('GET', '/salud');
    expect(r.s).toBe(200);
    expect(r.j).toMatchObject({ estado: 'ok', baseDatos: 'conectada', rolesConfigurados: 4 });
  });

  it('registro: contraseña sin número o sin letra → 400', async () => {
    const a = await api('POST', '/auth/registro', { correo, contrasena: 'solamenteletras', nombres: 'X', aceptaPoliticaDatos: true });
    const b = await api('POST', '/auth/registro', { correo, contrasena: '12345678', nombres: 'X', aceptaPoliticaDatos: true });
    expect(a.s).toBe(400);
    expect(b.s).toBe(400);
    expect(a.j.detalles[0].mensaje).toMatch(/número/);
    expect(b.j.detalles[0].mensaje).toMatch(/letra/);
  });

  it('registro → 201 con tokens, expiraEn (~15 min) y refreshExpiraEn (~30 días) en UTC', async () => {
    const r = await api('POST', '/auth/registro', { correo, contrasena: CONTRASENA, nombres: ' Prueba ', apellidos: 'Auth', aceptaPoliticaDatos: true });
    reg = r.j;
    expect(r.s).toBe(201);
    expect(Object.keys(r.j).sort()).toEqual(['accessToken', 'expiraEn', 'perfil', 'refreshExpiraEn', 'refreshToken']);
    const minutos = (iso: string) => (Date.parse(iso) - Date.now()) / 60000;
    expect(reg.expiraEn).toMatch(/Z$/);
    expect(Math.abs(minutos(reg.expiraEn) - 15)).toBeLessThanOrEqual(1);
    expect(Math.abs(minutos(reg.refreshExpiraEn) / 1440 - 30)).toBeLessThan(0.1);
    expect(reg.perfil.correo).toBe(correo.toLowerCase());
    expect(reg.perfil.nombres).toBe('Prueba');
  });

  it('registro duplicado (en mayúsculas) → 409', async () => {
    const r = await api('POST', '/auth/registro', { correo: correo.toUpperCase(), contrasena: CONTRASENA, nombres: 'X', aceptaPoliticaDatos: true });
    expect(r.s).toBe(409);
    expect(r.j.codigo).toBe('CORREO_REGISTRADO');
  });

  it('login: contraseña mala y correo inexistente → mismo 401 y mismo mensaje', async () => {
    const a = await api('POST', '/auth/login', { correo, contrasena: 'Equivocada1' });
    const b = await api('POST', '/auth/login', { correo: 'noexiste@x.test', contrasena: 'Equivocada1' });
    expect([a.s, b.s]).toEqual([401, 401]);
    expect(a.j.mensaje).toBe(b.j.mensaje);
    expect(a.j.mensaje).toBe('Correo o contraseña incorrectos');
  });

  it('login correcto → 200 y /yo con token → 200; sin token → 401', async () => {
    const r = await api('POST', '/auth/login', { correo, contrasena: CONTRASENA });
    log = r.j;
    expect(r.s).toBe(200);
    const yo = await api('GET', '/auth/yo', undefined, log.accessToken);
    expect(yo.s).toBe(200);
    expect(yo.j.perfil.nombres).toBe('Prueba');
    expect(yo.j.hogares).toEqual([]);
    expect((await api('GET', '/auth/yo')).s).toBe(401);
    expect((await api('GET', '/auth/yo', undefined, 'abc.def.ghi')).s).toBe(401);
    expect(JSON.stringify([reg, log, yo.j])).not.toMatch(/hash|argon2/i);
  });

  it('el refresh se guarda como HMAC-SHA256 con REFRESH_TOKEN_SECRET (no en claro ni SHA-256 simple)', async () => {
    const hmac = createHmac('sha256', process.env.REFRESH_TOKEN_SECRET!).update(log.refreshToken).digest('hex');
    const filas = await sql('SELECT 1 FROM sesiones WHERE token_hash = $1', [hmac]);
    expect(filas).toHaveLength(1);
    expect(await sql('SELECT 1 FROM sesiones WHERE token_hash = $1', [log.refreshToken])).toHaveLength(0);
  });

  it('refresh → 200 con tokens nuevos; reusarlo al instante → 401 TOKEN_YA_ROTADO y el nuevo sigue vivo', async () => {
    const r = await api('POST', '/auth/refresh', { refreshToken: log.refreshToken });
    expect(r.s).toBe(200);
    expect(r.j.refreshToken).not.toBe(log.refreshToken);
    const reuso = await api('POST', '/auth/refresh', { refreshToken: log.refreshToken });
    expect(reuso.s).toBe(401);
    expect(reuso.j.codigo).toBe('TOKEN_YA_ROTADO');
    expect((await api('POST', '/auth/refresh', { refreshToken: r.j.refreshToken })).s).toBe(200);
  });

  it('logout → 204 (idempotente) y ese refresh ya no sirve', async () => {
    const l1 = (await api('POST', '/auth/login', { correo, contrasena: CONTRASENA })).j;
    expect((await api('POST', '/auth/logout', { refreshToken: l1.refreshToken })).s).toBe(204);
    expect((await api('POST', '/auth/logout', { refreshToken: l1.refreshToken })).s).toBe(204);
    const r = await api('POST', '/auth/refresh', { refreshToken: l1.refreshToken });
    expect(r.s).toBe(401);
    expect(r.j.codigo).toBe('SESION_CERRADA');
  });

  it('logout-todo: sin token → 401; con token → 204 y revoca todas las sesiones', async () => {
    const s1 = (await api('POST', '/auth/login', { correo, contrasena: CONTRASENA })).j;
    const s2 = (await api('POST', '/auth/login', { correo, contrasena: CONTRASENA })).j;
    expect((await api('POST', '/auth/logout-todo')).s).toBe(401);
    expect((await api('POST', '/auth/logout-todo', undefined, s2.accessToken)).s).toBe(204);
    expect((await api('POST', '/auth/refresh', { refreshToken: s1.refreshToken })).s).toBe(401);
    expect((await api('POST', '/auth/refresh', { refreshToken: s2.refreshToken })).s).toBe(401);
  });

  it('bloqueo: 4 intentos → 401; el 5.º → 423 con minutos; la contraseña correcta sigue en 423 y no suma', async () => {
    const intentos = [];
    for (let i = 1; i <= 5; i++) intentos.push(await api('POST', '/auth/login', { correo, contrasena: `Mala${i}xx` }));
    expect(intentos.slice(0, 4).map((i) => i.s)).toEqual([401, 401, 401, 401]);
    expect(intentos[4]!.s).toBe(423);
    expect(intentos[4]!.j).toMatchObject({ codigo: 'CUENTA_BLOQUEADA', detalles: { minutosRestantes: 15 } });
    const [antes] = await sql<{ bloqueado_hasta: Date }>('SELECT bloqueado_hasta FROM usuarios WHERE correo = $1', [correo.toLowerCase()]);
    const r = await api('POST', '/auth/login', { correo, contrasena: CONTRASENA });
    expect(r.s).toBe(423);
    const [despues] = await sql<{ bloqueado_hasta: Date; intentos_fallidos: number }>(
      'SELECT bloqueado_hasta, intentos_fallidos FROM usuarios WHERE correo = $1',
      [correo.toLowerCase()],
    );
    expect(despues!.bloqueado_hasta.getTime()).toBe(antes!.bloqueado_hasta.getTime());
    expect(despues!.intentos_fallidos).toBe(0);
  });

  it('auditoría: REGISTRO, INICIAR_SESION, INICIO_FALLIDO, CUENTA_BLOQUEADA, CERRAR_SESION, CERRAR_TODAS_SESIONES', async () => {
    const acciones = (await sql<{ accion: string }>('SELECT DISTINCT accion FROM auditoria')).map((a) => a.accion);
    for (const a of ['REGISTRO', 'INICIAR_SESION', 'INICIO_FALLIDO', 'CUENTA_BLOQUEADA', 'CERRAR_SESION', 'CERRAR_TODAS_SESIONES', 'REFRESH_CONCURRENTE']) {
      expect(acciones).toContain(a);
    }
  });
});

describe('auth: límite de peticiones por IP (AUTH_RATE_LIMIT_MAX=10)', () => {
  let ctx: Contexto;
  beforeAll(async () => {
    ctx = await crearContexto({ AUTH_RATE_LIMIT_MAX: '10' });
  });
  afterAll(() => ctx.cerrar());

  it('la petición 11 a /auth/login → 429 DEMASIADOS_INTENTOS con Retry-After; otras rutas llevan su propio contador', async () => {
    const estados: number[] = [];
    let ultima: any;
    for (let i = 0; i < 11; i++) {
      ultima = await ctx.api('POST', '/auth/login', {});
      estados.push(ultima.s);
    }
    expect(estados.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(ultima.s).toBe(429);
    expect(ultima.j.codigo).toBe('DEMASIADOS_INTENTOS');
    expect(ultima.h['retry-after']).toBe('900');
    expect((await ctx.api('POST', '/auth/registro', {})).s).toBe(400); // contador propio
    expect((await ctx.api('POST', '/auth/logout', {})).s).toBe(400); // sin límite
  });
});
