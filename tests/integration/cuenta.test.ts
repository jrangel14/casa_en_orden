import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { CONTRASENA, correoPrueba, crearGasto, crearHogar, registrar, unir, type HogarCreado, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

describe('política de tratamiento de datos (Ley 1581)', () => {
  let ctx: Contexto;
  let api: Cliente;
  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
  });
  afterAll(() => ctx.cerrar());

  it('registrarse sin aceptarla, o con false → 400', async () => {
    const base = { correo: correoPrueba('Pol'), contrasena: CONTRASENA, nombres: 'Pol' };
    const sin = await api('POST', '/auth/registro', base);
    expect(sin.s).toBe(400);
    expect(sin.j.detalles).toContainEqual({ campo: 'aceptaPoliticaDatos', mensaje: 'Debes aceptar la política de tratamiento de datos' });
    expect((await api('POST', '/auth/registro', { ...base, aceptaPoliticaDatos: false })).s).toBe(400);
  });

  it('al registrarse se guarda la versión aceptada y la fecha; /auth/yo la muestra', async () => {
    const u = await registrar(api, 'Pol');
    const [f] = await sql<{ politica_datos_version: string; politica_datos_aceptada_en: Date }>(
      'SELECT politica_datos_version, politica_datos_aceptada_en FROM usuarios WHERE id = $1',
      [u.id],
    );
    expect(f!.politica_datos_version).toBe('2026-12');
    expect(f!.politica_datos_aceptada_en).toBeInstanceOf(Date);
    const yo = await api('GET', '/auth/yo', undefined, u.tok);
    expect(yo.j.perfil.politicaDatos).toEqual({ version: '2026-12', aceptadaEn: f!.politica_datos_aceptada_en.toISOString() });
  });

  it('la base exige versión y fecha juntas, y hash solo si la cuenta está activa (CHECK)', async () => {
    const u = await registrar(api, 'Check');
    await expect(sql('UPDATE usuarios SET politica_datos_aceptada_en = NULL WHERE id = $1', [u.id])).rejects.toThrow(/usuarios_politica_datos_chk/);
    await expect(sql('UPDATE usuarios SET contrasena_hash = NULL WHERE id = $1', [u.id])).rejects.toThrow(/usuarios_contrasena_eliminado_chk/);
  });
});

describe('transferir la propiedad del hogar', () => {
  let ctx: Contexto;
  let api: Cliente;
  let A: Usuario, B: Usuario, C: Usuario, X: Usuario;
  let H: HogarCreado;
  let T: string;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    [A, B, C, X] = [await registrar(api, 'Ana'), await registrar(api, 'Beto'), await registrar(api, 'Caro'), await registrar(api, 'Xavi')];
    H = await crearHogar(api, A, 'Casa transferencia', [B]);
    await unir(api, H.id, A, C, 2); // C = ADMINISTRADOR
    T = `/hogares/${H.id}/transferir-propiedad`;
  });
  afterAll(() => ctx.cerrar());

  it('un MIEMBRO (sin miembros.gestionar) → 403; un ADMINISTRADOR (no es el propietario) → 403', async () => {
    expect((await api('POST', T, { usuarioId: B.id }, B.tok)).s).toBe(403);
    const x = await api('POST', T, { usuarioId: B.id }, C.tok);
    expect(x.s).toBe(403);
    expect(x.j.mensaje).toBe('Solo el propietario puede transferir la propiedad');
  });

  it('a alguien que no es miembro activo, o a sí mismo → 400 MIEMBRO_INVALIDO; campo de más → 400', async () => {
    expect((await api('POST', T, { usuarioId: X.id }, A.tok)).j.codigo).toBe('MIEMBRO_INVALIDO');
    expect((await api('POST', T, { usuarioId: A.id }, A.tok)).j.codigo).toBe('MIEMBRO_INVALIDO');
    expect((await api('POST', T, { usuarioId: B.id, rolId: 1 }, A.tok)).s).toBe(400);
  });

  it('a un miembro activo → 200: él queda PROPIETARIO, el anterior ADMINISTRADOR y los porcentajes no cambian', async () => {
    const antes = (await api('GET', `/hogares/${H.id}`, undefined, A.tok)).j.miembros;
    const x = await api('POST', T, { usuarioId: B.id }, A.tok);
    expect(x.s).toBe(200);
    const rol = (u: Usuario) => x.j.miembros.find((m: any) => m.usuarioId === u.id).rol.codigo;
    expect([rol(A), rol(B), rol(C)]).toEqual(['ADMINISTRADOR', 'PROPIETARIO', 'ADMINISTRADOR']);
    const pct = (ms: any[]) => Object.fromEntries(ms.map((m) => [m.usuarioId, m.porcentajeBps]));
    expect(pct(x.j.miembros)).toEqual(pct(antes));
    const [a] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM auditoria WHERE hogar_id = $1 AND accion = 'TRANSFERIR_PROPIEDAD'`, [H.id]);
    expect(a!.n).toBe(1);
  });

  it('el anterior propietario ya no puede transferir; el nuevo sí', async () => {
    expect((await api('POST', T, { usuarioId: C.id }, A.tok)).s).toBe(403);
    expect((await api('POST', T, { usuarioId: A.id }, B.tok)).s).toBe(200);
  });
});

describe('eliminar cuenta (DELETE /usuarios/yo) y exportar datos', () => {
  let ctx: Contexto;
  let api: Cliente;
  let A: Usuario, B: Usuario, C: Usuario;
  let H: HogarCreado;
  let Hsolo: HogarCreado;
  let saldoBAntes: number;
  let gastoA: any;

  const saldoDe = async (u: Usuario) =>
    (await api('GET', `/hogares/${H.id}/saldos`, undefined, u.tok)).j.miembros.find((m: any) => m.usuarioId === u.id).saldoCop;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    [A, B, C] = [await registrar(api, 'Ana'), await registrar(api, 'Beto'), await registrar(api, 'Caro')];
    H = await crearHogar(api, A, 'Casa compartida', [B]); // IGUAL entre A y B
    Hsolo = await crearHogar(api, A, 'Casa de Ana sola');
    gastoA = await crearGasto(api, H.id, A.tok, { categoriaId: H.cats.Mercado, valorCop: 100000, fechaGasto: '2026-11-10' });
    await unir(api, H.id, A, C); // C entra después del gasto: no participa
    await api('POST', `/hogares/${H.id}/invitaciones`, {}, A.tok); // invitación vigente creada por A
    saldoBAntes = await saldoDe(B);
  });
  afterAll(() => ctx.cerrar());

  it('sin token → 401; sin contraseña o con campos de más → 400', async () => {
    expect((await api('DELETE', '/usuarios/yo', { contrasena: CONTRASENA })).s).toBe(401);
    expect((await api('DELETE', '/usuarios/yo', {}, A.tok)).s).toBe(400);
    expect((await api('DELETE', '/usuarios/yo', { contrasena: CONTRASENA, motivo: 'x' }, A.tok)).s).toBe(400);
  });

  it('contraseña incorrecta → 401 y suma un intento fallido, como el login', async () => {
    const x = await api('DELETE', '/usuarios/yo', { contrasena: 'Equivocada1' }, A.tok);
    expect(x.s).toBe(401);
    expect(x.j.mensaje).toBe('Contraseña incorrecta');
    const [f] = await sql<{ intentos_fallidos: number }>('SELECT intentos_fallidos FROM usuarios WHERE id = $1', [A.id]);
    expect(f!.intentos_fallidos).toBe(1);
  });

  it('propietario de un hogar con otros miembros → 409 DEBE_TRANSFERIR_PROPIEDAD con la lista (no el hogar donde está solo)', async () => {
    const x = await api('DELETE', '/usuarios/yo', { contrasena: CONTRASENA }, A.tok);
    expect(x.s).toBe(409);
    expect(x.j.codigo).toBe('DEBE_TRANSFERIR_PROPIEDAD');
    expect(x.j.detalles.hogares).toEqual([{ id: H.id, nombre: 'Casa compartida', miembrosActivos: 3 }]);
    expect((await api('GET', '/auth/yo', undefined, A.tok)).s).toBe(200); // nada cambió
  });

  it('exportar datos: cuenta, perfil, política, membresías, sesiones y dispositivos, sin hashes ni tokens', async () => {
    const x = await api('GET', '/usuarios/yo/datos', undefined, A.tok);
    expect(x.s).toBe(200);
    expect(x.h['content-disposition']).toMatch(/^attachment; filename="?mis-datos-casa-en-orden.json"?$/);
    expect(x.j.cuenta).toMatchObject({ id: A.id, correo: A.correo });
    expect(x.j.perfil).toMatchObject({ nombres: 'Ana', zonaHoraria: 'America/Bogota' });
    expect(x.j.politicaDatos.version).toBe('2026-12');
    expect(x.j.membresias.map((m: any) => [m.hogar.nombre, m.rol.codigo, m.activa]).sort()).toEqual([
      ['Casa compartida', 'PROPIETARIO', true],
      ['Casa de Ana sola', 'PROPIETARIO', true],
    ]);
    expect(x.j.sesionesAbiertas.length).toBeGreaterThanOrEqual(1);
    expect(x.j.dispositivosPush).toEqual([]);
    expect(JSON.stringify(x.j)).not.toMatch(/hash|argon2|token/i);
    expect((await api('GET', '/usuarios/yo/datos')).s).toBe(401);
  });

  it('tras transferir la propiedad, eliminar → 204', async () => {
    expect((await api('POST', `/hogares/${H.id}/transferir-propiedad`, { usuarioId: B.id }, A.tok)).s).toBe(200);
    expect((await api('DELETE', '/usuarios/yo', { contrasena: CONTRASENA }, A.tok)).s).toBe(204);
  });

  it('usuario y perfil anonimizados: correo reemplazado, sin hash ni datos personales, estado -1', async () => {
    const [u] = await sql<any>('SELECT correo, contrasena_hash, estado, intentos_fallidos, ultimo_acceso FROM usuarios WHERE id = $1', [A.id]);
    expect(u).toEqual({ correo: `eliminado+${A.id}@casaenorden.invalid`, contrasena_hash: null, estado: -1, intentos_fallidos: 0, ultimo_acceso: null });
    const [p] = await sql<any>('SELECT nombres, apellidos, telefono, foto_url, hogar_predeterminado_id, estado FROM perfiles WHERE usuario_id = $1', [A.id]);
    expect(p).toEqual({ nombres: 'Usuario eliminado', apellidos: null, telefono: null, foto_url: null, hogar_predeterminado_id: null, estado: -1 });
  });

  it('sesiones revocadas y sin IP ni dispositivo; auditoría conservada pero sin IP; ELIMINAR_CUENTA registrada', async () => {
    const [s] = await sql<{ vigentes: number; con_datos: number }>(
      `SELECT count(*) FILTER (WHERE revocada_en IS NULL)::int AS vigentes,
              count(*) FILTER (WHERE ip IS NOT NULL OR dispositivo IS NOT NULL)::int AS con_datos
         FROM sesiones WHERE usuario_id = $1`,
      [A.id],
    );
    expect(s).toEqual({ vigentes: 0, con_datos: 0 });
    const [a] = await sql<{ total: number; con_ip: number; eliminar: number }>(
      `SELECT count(*)::int AS total, count(ip)::int AS con_ip, count(*) FILTER (WHERE accion = 'ELIMINAR_CUENTA')::int AS eliminar
         FROM auditoria WHERE usuario_id = $1`,
      [A.id],
    );
    expect(a!.total).toBeGreaterThan(5);
    expect(a!.con_ip).toBe(0);
    expect(a!.eliminar).toBe(1);
  });

  it('retirado de sus hogares: el compartido sigue activo con los porcentajes en 10000; el que tenía solo queda inactivo', async () => {
    const m = await sql<{ hogar_id: string; estado: number; fecha_retiro: Date | null }>(
      'SELECT hogar_id, estado, fecha_retiro FROM miembros_hogar WHERE usuario_id = $1',
      [A.id],
    );
    expect(m).toHaveLength(2);
    expect(m.every((f) => f.estado === -1 && f.fecha_retiro)).toBe(true);
    const h = Object.fromEntries((await sql<{ id: string; estado: number }>('SELECT id, estado FROM hogares WHERE id = ANY($1)', [[H.id, Hsolo.id]])).map((f) => [f.id, f.estado]));
    expect(h).toEqual({ [H.id]: 1, [Hsolo.id]: -1 });
    const x = await api('GET', `/hogares/${H.id}`, undefined, B.tok);
    expect(x.j.miembros.map((mi: any) => mi.porcentajeBps).sort()).toEqual([5000, 5000]);
    const [inv] = await sql<{ n: number }>('SELECT count(*)::int AS n FROM invitaciones_hogar WHERE invitado_por_id = $1 AND revocada_en IS NULL AND aceptada_en IS NULL', [A.id]);
    expect(inv!.n).toBe(0);
  });

  it('los gastos no se tocan: el saldo de B es el mismo y el pagador aparece como "Usuario eliminado"', async () => {
    expect(await saldoDe(B)).toBe(saldoBAntes);
    expect(saldoBAntes).toBe(-50000);
    const g = await api('GET', `/hogares/${H.id}/gastos/${gastoA.id}`, undefined, B.tok);
    expect(g.s).toBe(200);
    expect(g.j.valorCop).toBe(100000);
    expect(g.j.pagadoPor).toEqual({ usuarioId: A.id, nombres: 'Usuario eliminado' });
  });

  it('el access token deja de servir al instante y el refresh → SESION_CERRADA', async () => {
    const yo = await api('GET', '/auth/yo', undefined, A.tok);
    expect(yo.s).toBe(401);
    expect(yo.j.mensaje).toBe('La sesión ya no es válida');
    expect((await api('POST', '/hogares', { nombre: 'Intento' }, A.tok)).s).toBe(401);
    expect((await api('POST', '/auth/refresh', { refreshToken: A.refresh })).j.codigo).toBe('SESION_CERRADA');
  });

  it('no se puede iniciar sesión ni con el correo anonimizado ni con el original', async () => {
    for (const correo of [`eliminado+${A.id}@casaenorden.invalid`, A.correo]) {
      const r = await api('POST', '/auth/login', { correo, contrasena: CONTRASENA });
      expect(r.s, correo).toBe(401);
      expect(r.j.mensaje).toBe('Correo o contraseña incorrectos');
    }
  });

  it('el correo original se puede registrar de nuevo, como una cuenta nueva', async () => {
    const r = await api('POST', '/auth/registro', { correo: A.correo, contrasena: CONTRASENA, nombres: 'Ana otra vez', aceptaPoliticaDatos: true });
    expect(r.s).toBe(201);
    expect(r.j.perfil.id).not.toBe(A.id);
    expect((await api('GET', '/hogares', undefined, r.j.accessToken)).j).toEqual([]);
  });

  it('exportar datos de B tras quedar como propietario: incluye la membresía', async () => {
    const x = await api('GET', '/usuarios/yo/datos', undefined, B.tok);
    expect(x.j.membresias).toEqual([expect.objectContaining({ hogar: { id: H.id, nombre: 'Casa compartida', activo: true }, rol: expect.objectContaining({ codigo: 'PROPIETARIO' }), activa: true })]);
  });
});

describe('bloqueo al confirmar la contraseña y autenticar con la cuenta bloqueada', () => {
  let ctx: Contexto;
  let api: Cliente;
  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
  });
  afterAll(() => ctx.cerrar());

  it('5 contraseñas incorrectas al eliminar → el 5.º responde 423 y la cuenta no se elimina', async () => {
    const D = await registrar(api, 'Dani');
    const r = [];
    for (let i = 0; i < 5; i++) r.push((await api('DELETE', '/usuarios/yo', { contrasena: `Mala${i}xx` }, D.tok)).s);
    expect(r).toEqual([401, 401, 401, 401, 423]);
    expect((await api('DELETE', '/usuarios/yo', { contrasena: CONTRASENA }, D.tok)).s).toBe(423);
    const [f] = await sql<{ estado: number }>('SELECT estado FROM usuarios WHERE id = $1', [D.id]);
    expect(f!.estado).toBe(1);
  });

  it("bloqueo indefinido ('infinity'): el access token vigente recibe 423 en cualquier ruta autenticada", async () => {
    const E = await registrar(api, 'Eva');
    await sql(`UPDATE usuarios SET bloqueado_hasta = 'infinity' WHERE id = $1`, [E.id]);
    const r = await api('GET', '/hogares', undefined, E.tok);
    expect(r.s).toBe(423);
    expect(r.j.detalles).toEqual({ indefinido: true });
  });
});
