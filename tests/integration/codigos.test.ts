import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Buzon, type Cliente, type Contexto } from '../helpers/contexto.js';
import { CONTRASENA, iniciarSesion, registrar, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

const NUEVA = 'OtraClave456';
const esperarMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Simula que pasó el tiempo: corre hacia atrás las fechas de emisión de los códigos del usuario. */
const retrocederEmisiones = (usuarioId: string, segundos = 61) =>
  sql(`UPDATE tokens_verificacion SET fecha_creacion = fecha_creacion - make_interval(secs => $2) WHERE usuario_id = $1`, [usuarioId, segundos]);

/** Un código de 6 dígitos distinto del dado. */
const otroCodigo = (c: string) => String((Number(c) + 1) % 1_000_000).padStart(6, '0');

describe('verificación de correo', () => {
  let ctx: Contexto;
  let api: Cliente;
  let buzon: Buzon;
  let U: Usuario;

  beforeAll(async () => {
    ctx = await crearContexto();
    ({ api, buzon } = ctx);
    U = await registrar(api, 'Vera');
  });
  afterAll(() => ctx.cerrar());

  it('al registrarse llega un correo en español con el código (texto y HTML) y el perfil dice correoVerificado: false', async () => {
    const [m] = buzon.de(U.correo);
    const codigo = buzon.ultimoCodigo(U.correo)!;
    expect(codigo).toMatch(/^\d{6}$/);
    expect(m!.asunto).toBe(`${codigo} es tu código para verificar tu correo`);
    expect(m!.texto).toContain(`Hola, Vera:`);
    expect(m!.texto).toContain('24 horas');
    expect(m!.html).toContain(`>${codigo}</p>`);
    expect((await api('GET', '/auth/yo', undefined, U.tok)).j.perfil.correoVerificado).toBe(false);
  });

  it('en la base solo está HMAC("<id>:<código>"), nunca el código', async () => {
    const codigo = buzon.ultimoCodigo(U.correo)!;
    const [t] = await sql<{ id: string; token_hash: string }>(
      `SELECT id, token_hash FROM tokens_verificacion WHERE usuario_id = $1 AND tipo = 'VERIFICAR_CORREO' AND estado = 1`,
      [U.id],
    );
    expect(t!.token_hash).toBe(createHmac('sha256', process.env.REFRESH_TOKEN_SECRET!).update(`${t!.id}:${codigo}`).digest('hex'));
    expect(t!.token_hash).not.toContain(codigo);
  });

  it('sin token → 401; formato distinto de 6 dígitos → 400', async () => {
    expect((await api('POST', '/auth/verificar-correo', { codigo: '123456' })).s).toBe(401);
    expect((await api('POST', '/auth/verificar-correo', { codigo: '12345' }, U.tok)).s).toBe(400);
    expect((await api('POST', '/auth/verificar-correo', { codigo: 'abcdef' }, U.tok)).s).toBe(400);
  });

  it('código incorrecto → 400 CODIGO_INVALIDO y cuenta un intento', async () => {
    const x = await api('POST', '/auth/verificar-correo', { codigo: otroCodigo(buzon.ultimoCodigo(U.correo)!) }, U.tok);
    expect(x.s).toBe(400);
    expect(x.j.codigo).toBe('CODIGO_INVALIDO');
    const [t] = await sql<{ intentos: number }>(`SELECT intentos FROM tokens_verificacion WHERE usuario_id = $1 AND estado = 1`, [U.id]);
    expect(t!.intentos).toBe(1);
  });

  it('código correcto → 200 con correoVerificado: true y la fecha en la base', async () => {
    const x = await api('POST', '/auth/verificar-correo', { codigo: buzon.ultimoCodigo(U.correo)! }, U.tok);
    expect(x.s).toBe(200);
    expect(x.j.perfil.correoVerificado).toBe(true);
    const [u] = await sql<{ correo_verificado_en: Date | null }>('SELECT correo_verificado_en FROM usuarios WHERE id = $1', [U.id]);
    expect(u!.correo_verificado_en).toBeInstanceOf(Date);
  });

  it('reutilizar el código o pedir otro ya verificado → 409 CORREO_YA_VERIFICADO', async () => {
    expect((await api('POST', '/auth/verificar-correo', { codigo: buzon.ultimoCodigo(U.correo)! }, U.tok)).j.codigo).toBe('CORREO_YA_VERIFICADO');
    expect((await api('POST', '/auth/reenviar-verificacion', undefined, U.tok)).j.codigo).toBe('CORREO_YA_VERIFICADO');
  });

  it('código vencido (más de 24 h) → 400 CODIGO_VENCIDO', async () => {
    const V = await registrar(api, 'Vencido');
    await sql(`UPDATE tokens_verificacion SET expira_en = now() - interval '1 minute' WHERE usuario_id = $1`, [V.id]);
    const x = await api('POST', '/auth/verificar-correo', { codigo: buzon.ultimoCodigo(V.correo)! }, V.tok);
    expect(x.s).toBe(400);
    expect(x.j.codigo).toBe('CODIGO_VENCIDO');
  });

  it('5 códigos incorrectos: 4 × CODIGO_INVALIDO y el 5.º CODIGO_AGOTADO; después ni el correcto sirve', async () => {
    const W = await registrar(api, 'Intentos');
    const bueno = buzon.ultimoCodigo(W.correo)!;
    const codigos = [];
    for (let i = 0; i < 5; i++) codigos.push((await api('POST', '/auth/verificar-correo', { codigo: otroCodigo(bueno) }, W.tok)).j.codigo);
    expect(codigos).toEqual(['CODIGO_INVALIDO', 'CODIGO_INVALIDO', 'CODIGO_INVALIDO', 'CODIGO_INVALIDO', 'CODIGO_AGOTADO']);
    expect((await api('POST', '/auth/verificar-correo', { codigo: bueno }, W.tok)).j.codigo).toBe('CODIGO_AGOTADO');
  });

  it('reenviar antes de 60 s → 429 CODIGO_RECIENTE; después, un código nuevo que invalida el anterior', async () => {
    const R = await registrar(api, 'Reenvio');
    const viejo = buzon.ultimoCodigo(R.correo)!;
    const pronto = await api('POST', '/auth/reenviar-verificacion', undefined, R.tok);
    expect(pronto.s).toBe(429);
    expect(pronto.j.codigo).toBe('CODIGO_RECIENTE');
    expect(pronto.j.detalles.segundosRestantes).toBeGreaterThan(50);

    await retrocederEmisiones(R.id);
    const x = await api('POST', '/auth/reenviar-verificacion', undefined, R.tok);
    expect(x.s).toBe(202);
    expect(x.j.mensaje).toBe(`Te enviamos un código a ${R.correo}`);
    const nuevo = buzon.ultimoCodigo(R.correo)!;
    expect(buzon.de(R.correo)).toHaveLength(2);
    if (viejo !== nuevo) {
      expect((await api('POST', '/auth/verificar-correo', { codigo: viejo }, R.tok)).j.codigo).toBe('CODIGO_INVALIDO');
    }
    expect((await api('POST', '/auth/verificar-correo', { codigo: nuevo }, R.tok)).s).toBe(200);
  });

  it('máximo 5 códigos por hora y tipo → el 6.º 429 DEMASIADOS_CODIGOS', async () => {
    const M = await registrar(api, 'Muchos'); // 1.º (registro)
    const estados = [];
    for (let i = 0; i < 5; i++) {
      await retrocederEmisiones(M.id); // pasa el minuto, pero no la hora
      const x = await api('POST', '/auth/reenviar-verificacion', undefined, M.tok);
      estados.push(x.s === 429 ? x.j.codigo : x.s);
    }
    expect(estados).toEqual([202, 202, 202, 202, 'DEMASIADOS_CODIGOS']);
  });

  it('la auditoría registra los envíos y fallos sin guardar nunca el código', async () => {
    const filas = await sql<{ accion: string; datos: string | null }>('SELECT accion, datos::text AS datos FROM auditoria WHERE usuario_id = $1', [U.id]);
    const acciones = filas.map((f) => f.accion);
    for (const a of ['ENVIAR_CODIGO', 'CODIGO_FALLIDO', 'VERIFICAR_CORREO']) expect(acciones).toContain(a);
    const codigo = buzon.ultimoCodigo(U.correo)!;
    expect(filas.every((f) => !f.datos?.includes(codigo))).toBe(true);
  });
});

describe('recuperación de contraseña', () => {
  let ctx: Contexto;
  let api: Cliente;
  let buzon: Buzon;
  let U: Usuario;
  const MENSAJE_202 = 'Si el correo corresponde a una cuenta, te enviamos un código para restablecer la contraseña';
  const ERROR_400 = { codigo: 'CODIGO_INVALIDO', mensaje: 'El código no es válido o venció. Solicita uno nuevo' };
  const recuperaciones = (correo: string) => buzon.de(correo).filter((m) => m.asunto.includes('restablecer'));

  beforeAll(async () => {
    ctx = await crearContexto();
    ({ api, buzon } = ctx);
    U = await registrar(api, 'Rita');
  });
  afterAll(() => ctx.cerrar());

  it('olvide-contrasena con un correo inexistente → 202 con el mismo mensaje, y no se envía nada', async () => {
    const correo = 'nadie.registrado@casaenorden.test';
    const x = await api('POST', '/auth/olvide-contrasena', { correo });
    expect(x.s).toBe(202);
    expect(x.j).toEqual({ mensaje: MENSAJE_202 });
    await esperarMs(300);
    expect(buzon.de(correo)).toEqual([]);
  });

  it('con un correo existente → el mismo 202 y llega el código (vence en 15 minutos)', async () => {
    const x = await api('POST', '/auth/olvide-contrasena', { correo: U.correo.toUpperCase() });
    expect(x.s).toBe(202);
    expect(x.j).toEqual({ mensaje: MENSAJE_202 });
    await buzon.esperar(U.correo, 2); // verificación del registro + recuperación
    const [m] = recuperaciones(U.correo);
    expect(m!.asunto).toMatch(/^\d{6} es tu código para restablecer tu contraseña$/);
    expect(m!.texto).toContain('15 minutos');
  });

  it('pedirlo otra vez antes de 60 s → 202 igual, pero no se envía otro (límite por cuenta sin revelar nada)', async () => {
    const x = await api('POST', '/auth/olvide-contrasena', { correo: U.correo });
    expect(x.s).toBe(202);
    expect(x.j).toEqual({ mensaje: MENSAJE_202 });
    await esperarMs(300);
    expect(recuperaciones(U.correo)).toHaveLength(1);
  });

  it('errores genéricos: correo inexistente, código incorrecto y código vencido → el mismo 400 CODIGO_INVALIDO', async () => {
    const codigo = buzon.ultimoCodigo(U.correo)!;
    const inexistente = await api('POST', '/auth/restablecer-contrasena', { correo: 'nadie@casaenorden.test', codigo, contrasenaNueva: NUEVA });
    const incorrecto = await api('POST', '/auth/restablecer-contrasena', { correo: U.correo, codigo: otroCodigo(codigo), contrasenaNueva: NUEVA });
    expect([inexistente.s, incorrecto.s]).toEqual([400, 400]);
    expect(inexistente.j).toEqual(ERROR_400);
    expect(incorrecto.j).toEqual(ERROR_400);

    const V = await registrar(api, 'Vence');
    await api('POST', '/auth/olvide-contrasena', { correo: V.correo });
    await buzon.esperar(V.correo, 2);
    await sql(`UPDATE tokens_verificacion SET expira_en = now() - interval '1 second' WHERE usuario_id = $1 AND tipo = 'RECUPERAR_CONTRASENA'`, [V.id]);
    const vencido = await api('POST', '/auth/restablecer-contrasena', { correo: V.correo, codigo: buzon.ultimoCodigo(V.correo)!, contrasenaNueva: NUEVA });
    expect(vencido.j).toEqual(ERROR_400);
  });

  it('contraseña nueva débil → 400 de validación (mismas reglas del registro)', async () => {
    const x = await api('POST', '/auth/restablecer-contrasena', { correo: U.correo, codigo: '123456', contrasenaNueva: 'corta' });
    expect(x.s).toBe(400);
    expect(x.j.codigo).toBe('VALIDACION');
  });

  it('restablecer: cambia la contraseña, quita el bloqueo temporal, verifica el correo y revoca TODAS las sesiones', async () => {
    const otraSesion = await iniciarSesion(api, U);
    for (let i = 0; i < 5; i++) await api('POST', '/auth/login', { correo: U.correo, contrasena: `Mala${i}xx` });
    expect((await api('POST', '/auth/login', { correo: U.correo, contrasena: CONTRASENA })).s).toBe(423);

    const codigo = buzon.ultimoCodigo(U.correo)!;
    const x = await api('POST', '/auth/restablecer-contrasena', { correo: U.correo, codigo, contrasenaNueva: NUEVA });
    expect(x.s).toBe(200);
    expect(x.j).toEqual({ mensaje: 'Contraseña actualizada. Inicia sesión con tu nueva contraseña' });

    for (const refresh of [U.refresh, otraSesion.refreshToken]) {
      expect((await api('POST', '/auth/refresh', { refreshToken: refresh })).j.codigo).toBe('SESION_CERRADA');
    }
    expect((await api('POST', '/auth/login', { correo: U.correo, contrasena: CONTRASENA })).s).toBe(401);
    const nueva = await api('POST', '/auth/login', { correo: U.correo, contrasena: NUEVA });
    expect(nueva.s).toBe(200);
    expect(nueva.j.perfil.correoVerificado).toBe(true);
    const [a] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM auditoria WHERE usuario_id = $1 AND accion = 'RESTABLECER_CONTRASENA'`, [U.id]);
    expect(a!.n).toBe(1);

    // Reutilizar el mismo código → el error genérico.
    expect((await api('POST', '/auth/restablecer-contrasena', { correo: U.correo, codigo, contrasenaNueva: 'Tercera789x' })).j).toEqual(ERROR_400);
  });

  it("bloqueo indefinido ('infinity'): olvide-contrasena responde 202 pero no envía, y restablecer → 400", async () => {
    const B = await registrar(api, 'Bloq');
    await sql(`UPDATE usuarios SET bloqueado_hasta = 'infinity' WHERE id = $1`, [B.id]);
    expect((await api('POST', '/auth/olvide-contrasena', { correo: B.correo })).s).toBe(202);
    await esperarMs(300);
    expect(recuperaciones(B.correo)).toEqual([]);
    expect((await api('POST', '/auth/restablecer-contrasena', { correo: B.correo, codigo: '123456', contrasenaNueva: NUEVA })).j).toEqual(ERROR_400);
  });
});

describe('límite por IP en los endpoints de códigos (AUTH_RATE_LIMIT_MAX=3)', () => {
  let ctx: Contexto;
  beforeAll(async () => {
    ctx = await crearContexto({ AUTH_RATE_LIMIT_MAX: '3' });
  });
  afterAll(() => ctx.cerrar());

  it('la 4.ª petición a olvide-contrasena → 429; restablecer-contrasena lleva su propio contador', async () => {
    const estados = [];
    for (let i = 0; i < 4; i++) estados.push((await ctx.api('POST', '/auth/olvide-contrasena', { correo: `x${i}@casaenorden.test` })).s);
    expect(estados).toEqual([202, 202, 202, 429]);
    const r = await ctx.api('POST', '/auth/restablecer-contrasena', { correo: 'x@casaenorden.test', codigo: '123456', contrasenaNueva: NUEVA });
    expect(r.s).toBe(400);
  });
});
