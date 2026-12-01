import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { registrar, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

/** Correcciones de la auditoría de seguridad C1–C11 (cupo de membresías bajo a propósito). */
describe('seguridad (C1–C11)', () => {
  let ctx: Contexto;
  let api: Cliente;
  let O: Usuario, M: Usuario, X: Usuario, Y: Usuario;
  let H: string;
  let H3: string;
  let h2: string;

  beforeAll(async () => {
    ctx = await crearContexto({ MAX_MEMBRESIAS_POR_USUARIO: '2', MAX_HOGARES_PROPIOS: '3' });
    // Todas las peticiones llevan un X-Forwarded-For falso: con TRUST_PROXY=0 se debe ignorar (C9).
    const base = ctx.api;
    api = (m, p, c, t, e) => base(m, p, c, t, { 'x-forwarded-for': '203.0.113.99', ...e });
    [O, M, X, Y] = [await registrar(api, 'Olga'), await registrar(api, 'Mario'), await registrar(api, 'Ximena'), await registrar(api, 'Yesid')];
    H = (await api('POST', '/hogares', { nombre: 'Hogar C1' }, O.tok)).j.id;
  });
  afterAll(() => ctx.cerrar());

  describe('C1: invitaciones según el rol', () => {
    let invAdmin: any, invDeM: any;

    beforeAll(async () => {
      invAdmin = (await api('POST', `/hogares/${H}/invitaciones`, { rolId: 2 }, O.tok)).j;
      const invM = (await api('POST', `/hogares/${H}/invitaciones`, {}, O.tok)).j;
      await api('POST', '/hogares/unirse', { codigo: invM.codigo }, M.tok);
      invDeM = (await api('POST', `/hogares/${H}/invitaciones`, { rolId: 4 }, M.tok)).j;
    });

    it('un MIEMBRO lista solo sus invitaciones y no ve el código de la de ADMINISTRADOR', async () => {
      const x = await api('GET', `/hogares/${H}/invitaciones`, undefined, M.tok);
      expect(x.s).toBe(200);
      expect(x.j.map((i: any) => i.codigo)).toEqual([invDeM.codigo]);
    });

    it('el PROPIETARIO lista todas (incluida la del MIEMBRO)', async () => {
      const x = await api('GET', `/hogares/${H}/invitaciones`, undefined, O.tok);
      expect(x.j).toHaveLength(2);
      expect(x.j.some((i: any) => i.id === invDeM.id)).toBe(true);
    });

    it('un MIEMBRO revoca la del propietario → 404 (no la revela) y sigue vigente', async () => {
      const x = await api('DELETE', `/hogares/${H}/invitaciones/${invAdmin.id}`, undefined, M.tok);
      expect(x.s).toBe(404);
      expect(x.j.codigo).toBe('INVITACION_NO_VIGENTE');
      expect((await api('GET', `/hogares/${H}/invitaciones`, undefined, O.tok)).j.some((i: any) => i.id === invAdmin.id)).toBe(true);
    });

    it('un MIEMBRO revoca la suya → 204; el PROPIETARIO revoca una del MIEMBRO → 204', async () => {
      expect((await api('DELETE', `/hogares/${H}/invitaciones/${invDeM.id}`, undefined, M.tok)).s).toBe(204);
      const otra = (await api('POST', `/hogares/${H}/invitaciones`, { rolId: 3 }, M.tok)).j;
      expect((await api('DELETE', `/hogares/${H}/invitaciones/${otra.id}`, undefined, O.tok)).s).toBe(204);
    });
  });

  describe('C2 + C7: esquemas estrictos y errores limpios', () => {
    it('POST /hogares con un campo de más → 400 con detalles [{ campo, mensaje }]', async () => {
      const x = await api('POST', '/hogares', { nombre: 'X', creadoPorId: O.id }, Y.tok);
      expect(x.s).toBe(400);
      expect(x.j.codigo).toBe('VALIDACION');
      expect(x.j.detalles).toEqual([{ campo: 'creadoPorId', mensaje: 'Campo no permitido' }]);
    });

    it('PATCH /hogares/:id y login con campos de más → 400', async () => {
      expect((await api('PATCH', `/hogares/${H}`, { nombre: 'Y', hogarId: H }, O.tok)).s).toBe(400);
      expect((await api('POST', '/auth/login', { correo: O.correo, contrasena: 'x', esSuperadmin: true })).s).toBe(400);
    });

    it('mensajes en español, sin "pattern" ni issues crudos', async () => {
      const x = await api('POST', '/auth/registro', { correo: 'malo', contrasena: '1', nombres: '' });
      expect(x.s).toBe(400);
      expect(JSON.stringify(x.j)).not.toContain('pattern');
      expect(x.j.detalles.every((d: any) => Object.keys(d).sort().join() === 'campo,mensaje')).toBe(true);
    });
  });

  describe('C3: cuerpo mal formado o grande', () => {
    it('JSON mal formado → 400 JSON_INVALIDO', async () => {
      const x = await api('POST', '/auth/login', '{"correo":');
      expect(x.s).toBe(400);
      expect(x.j.codigo).toBe('JSON_INVALIDO');
    });

    it('cuerpo de ~150 KB → 413; de ~50 KB pasa el límite y falla por el .max(80)', async () => {
      const grande = await api('POST', '/hogares', JSON.stringify({ nombre: 'a'.repeat(150_000) }), O.tok);
      expect(grande.s).toBe(413);
      expect(grande.j.codigo).toBe('CUERPO_DEMASIADO_GRANDE');
      const medio = await api('POST', '/hogares', JSON.stringify({ nombre: 'a'.repeat(50_000) }), O.tok);
      expect(medio.s).toBe(400);
      expect(medio.j.codigo).toBe('VALIDACION');
    });
  });

  describe('C4: cupos', () => {
    it('el 4.º hogar propio → 409 LIMITE_HOGARES (máximo 3)', async () => {
      expect((await api('POST', '/hogares', { nombre: 'Hogar 2' }, O.tok)).s).toBe(201);
      H3 = (await api('POST', '/hogares', { nombre: 'Hogar 3' }, O.tok)).j.id;
      const x = await api('POST', '/hogares', { nombre: 'Hogar 4' }, O.tok);
      expect(x.s).toBe(409);
      expect(x.j.codigo).toBe('LIMITE_HOGARES');
      expect(x.j.detalles.maximo).toBe(3);
    });

    it('5 hogares A LA VEZ → exactamente 3 × 201 y 2 × 409', async () => {
      const r = await Promise.all(Array.from({ length: 5 }, (_, i) => api('POST', '/hogares', { nombre: `Y${i}` }, Y.tok)));
      expect(r.map((p) => p.s).sort()).toEqual([201, 201, 201, 409, 409]);
    });

    it('con 2 membresías (máximo 2) unirse a otro → 409 LIMITE_MEMBRESIAS', async () => {
      const ids = ((await api('GET', '/hogares', undefined, O.tok)).j as any[]).map((h) => h.id).filter((id) => id !== H3);
      h2 = ids[1];
      for (const hid of ids.slice(0, 2)) {
        const inv = (await api('POST', `/hogares/${hid}/invitaciones`, {}, O.tok)).j;
        expect((await api('POST', '/hogares/unirse', { codigo: inv.codigo }, X.tok)).s).toBe(200);
      }
      const invH3 = (await api('POST', `/hogares/${H3}/invitaciones`, {}, O.tok)).j;
      const x = await api('POST', '/hogares/unirse', { codigo: invH3.codigo }, X.tok);
      expect(x.s).toBe(409);
      expect(x.j.codigo).toBe('LIMITE_MEMBRESIAS');
    });

    it('invitaciones vigentes por hogar: la 21.ª → 409 LIMITE_INVITACIONES', async () => {
      let creadas = 1; // la del caso anterior sigue vigente
      let ultimo: any;
      while (creadas < 25) {
        ultimo = await api('POST', `/hogares/${H3}/invitaciones`, {}, O.tok);
        if (ultimo.s !== 201) break;
        creadas++;
      }
      expect(creadas).toBe(20);
      expect(ultimo.s).toBe(409);
      expect(ultimo.j.codigo).toBe('LIMITE_INVITACIONES');
    });

    it('POST /hogares y POST /invitaciones llevan rate limit (RateLimit-Policy)', async () => {
      expect((await api('POST', '/hogares', { nombre: 'Z' }, X.tok)).h['ratelimit-policy']).toBeTruthy();
      expect((await api('POST', `/hogares/${H}/invitaciones`, {}, O.tok)).h['ratelimit-policy']).toBeTruthy();
    });
  });

  describe('C5: hogar inactivo', () => {
    it('listar o crear invitaciones en un hogar inactivo → 404', async () => {
      await sql('UPDATE hogares SET estado = -1 WHERE id = $1', [h2]);
      expect((await api('GET', `/hogares/${h2}/invitaciones`, undefined, O.tok)).s).toBe(404);
      expect((await api('POST', `/hogares/${h2}/invitaciones`, {}, O.tok)).s).toBe(404);
    });
  });

  describe('C6: refreshToken con longitud exacta', () => {
    it('"abc" → 400; 200 caracteres → 400; el real (64) → 200', async () => {
      expect((await api('POST', '/auth/refresh', { refreshToken: 'abc' })).s).toBe(400);
      expect((await api('POST', '/auth/logout', { refreshToken: 'a'.repeat(200) })).s).toBe(400);
      expect(O.refresh).toHaveLength(64);
      expect((await api('POST', '/auth/refresh', { refreshToken: O.refresh })).s).toBe(200);
    });
  });

  describe('C8: validate con query', () => {
    it('la query validada queda en res.locals.query con los tipos convertidos', async () => {
      const { validate } = await import('../../src/middlewares/validate.middleware.js');
      const locals: Record<string, unknown> = {};
      validate({ query: z.strictObject({ pagina: z.coerce.number().int() }) })({ query: { pagina: '5' } } as any, { locals } as any, () => {});
      expect(locals.query).toEqual({ pagina: 5 });
    });
  });

  describe('C9: TRUST_PROXY=0 ignora X-Forwarded-For', () => {
    it('la IP auditada NO es la del encabezado falso', async () => {
      const [a] = await sql<{ ip: string | null }>(`SELECT ip FROM auditoria WHERE usuario_id = $1 AND accion = 'REGISTRO'`, [O.id]);
      expect(a).toBeDefined();
      expect(a!.ip).not.toBe('203.0.113.99');
    });
  });

  describe('C11: el log de SQL no muestra valores', () => {
    it('ocultarValores reemplaza los literales de texto (incluidas comillas escapadas)', async () => {
      const { ocultarValores } = await import('../../src/db/sequelize.js');
      expect(ocultarValores(`SELECT * FROM usuarios WHERE correo = 'a@b.co' AND nombres = 'O''Neil' AND estado = 1`)).toBe(
        `SELECT * FROM usuarios WHERE correo = '?' AND nombres = '?' AND estado = 1`,
      );
    });
  });
});
