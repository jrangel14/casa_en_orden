import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { iniciarSesion, registrar, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

/** Refresh concurrente, período de gracia, reutilización (robo) y sesión cerrada (D-27). */
describe('rotación del refresh token', () => {
  let ctx: Contexto;
  let api: Cliente;
  let u: Usuario;
  let otraSesion: string;
  let actual: string;
  const rotados: string[] = [];

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    u = await registrar(api, 'Rota');
    otraSesion = (await iniciarSesion(api, u)).refreshToken; // otro dispositivo del mismo usuario
    actual = u.refresh;
  });
  afterAll(() => ctx.cerrar());

  it('dos refresh en paralelo con el mismo token (5 rondas): uno 200 y otro 401 TOKEN_YA_ROTADO', async () => {
    for (let ronda = 1; ronda <= 5; ronda++) {
      const [a, b] = await Promise.all([
        api('POST', '/auth/refresh', { refreshToken: actual }),
        api('POST', '/auth/refresh', { refreshToken: actual }),
      ]);
      const ganador = [a, b].find((x) => x.s === 200);
      const perdedor = [a, b].find((x) => x.s !== 200);
      expect(ganador, `ronda ${ronda}`).toBeDefined();
      expect(perdedor?.s).toBe(401);
      expect(perdedor?.j.codigo).toBe('TOKEN_YA_ROTADO');
      rotados.push(actual);
      actual = ganador!.j.refreshToken;
    }
  });

  it('no se cerraron otras sesiones ni la cadena', async () => {
    const b = await api('POST', '/auth/refresh', { refreshToken: otraSesion });
    expect(b.s).toBe(200);
    otraSesion = b.j.refreshToken;
    const a = await api('POST', '/auth/refresh', { refreshToken: actual });
    expect(a.s).toBe(200);
    actual = a.j.refreshToken;
  });

  it('las carreras no duplicaron sesiones: cada sesión rotada tiene exactamente un reemplazo', async () => {
    const [f] = await sql<{ rotadas: number; reemplazos: number }>(
      `SELECT count(*) FILTER (WHERE reemplazada_por_id IS NOT NULL)::int AS rotadas,
              count(DISTINCT reemplazada_por_id)::int AS reemplazos
         FROM sesiones WHERE usuario_id = $1`,
      [u.id],
    );
    expect(f!.rotadas).toBe(7); // 5 rondas + otra sesión + cadena
    expect(f!.reemplazos).toBe(7);
    const [aud] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM auditoria WHERE usuario_id = $1 AND accion = 'REFRESH_CONCURRENTE'`, [u.id]);
    expect(aud!.n).toBe(5);
  });

  it('un token cerrado por logout → 401 SESION_CERRADA, sin cerrar las demás', async () => {
    const c = (await iniciarSesion(api, u)).refreshToken;
    expect((await api('POST', '/auth/logout', { refreshToken: c })).s).toBe(204);
    const r = await api('POST', '/auth/refresh', { refreshToken: c });
    expect(r.s).toBe(401);
    expect(r.j.codigo).toBe('SESION_CERRADA');
    const a = await api('POST', '/auth/refresh', { refreshToken: actual });
    expect(a.s).toBe(200);
    actual = a.j.refreshToken;
  });

  it('reusar un token rotado fuera de la gracia → 401 REUTILIZACION_DETECTADA y se cierran TODAS las sesiones', async () => {
    // En lugar de esperar 30 s: las rotaciones pasan a haber ocurrido hace un minuto.
    await sql(`UPDATE sesiones SET revocada_en = revocada_en - interval '60 seconds' WHERE usuario_id = $1 AND reemplazada_por_id IS NOT NULL`, [u.id]);
    const r = await api('POST', '/auth/refresh', { refreshToken: rotados[0] });
    expect(r.s).toBe(401);
    expect(r.j.codigo).toBe('REUTILIZACION_DETECTADA');
    for (const t of [actual, otraSesion]) {
      const x = await api('POST', '/auth/refresh', { refreshToken: t });
      expect(x.j.codigo).toBe('SESION_CERRADA');
    }
    const otra = await api('POST', '/auth/refresh', { refreshToken: rotados[0] });
    expect(otra.j.codigo).toBe('REUTILIZACION_DETECTADA');
    const [aud] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM auditoria WHERE usuario_id = $1 AND accion = 'REUTILIZACION_TOKEN'`, [u.id]);
    expect(aud!.n).toBe(2);
  });
});
