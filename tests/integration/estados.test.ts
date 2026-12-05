import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { CONTRASENA, registrar, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

/** Reglas de acceso con el estado numérico (D-16, D-31). */
describe('estados de usuario', () => {
  let ctx: Contexto;
  let api: Cliente;
  let u: Usuario;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    u = await registrar(api, 'Estado');
  });
  afterAll(() => ctx.cerrar());

  it('al registrarse: estado 1 y correo_verificado_en NULL (pendiente de verificar)', async () => {
    const [f] = await sql<{ estado: number; correo_verificado_en: Date | null }>('SELECT estado, correo_verificado_en FROM usuarios WHERE id = $1', [u.id]);
    expect(f).toEqual({ estado: 1, correo_verificado_en: null });
  });

  it('pendiente de verificar SÍ puede iniciar sesión', async () => {
    expect((await api('POST', '/auth/login', { correo: u.correo, contrasena: CONTRASENA })).s).toBe(200);
  });

  it("bloqueado_hasta = 'infinity' → 423 indefinido, y su refresh → SESION_CERRADA", async () => {
    await sql(`UPDATE usuarios SET bloqueado_hasta = 'infinity' WHERE id = $1`, [u.id]);
    const r = await api('POST', '/auth/login', { correo: u.correo, contrasena: CONTRASENA });
    expect(r.s).toBe(423);
    expect(r.j.detalles).toEqual({ indefinido: true });
    const x = await api('POST', '/auth/refresh', { refreshToken: u.refresh });
    expect(x.j.codigo).toBe('SESION_CERRADA');
  });

  it('estado -1 (eliminado) con la contraseña correcta → 401 genérico', async () => {
    await sql('UPDATE usuarios SET bloqueado_hasta = NULL, estado = -1 WHERE id = $1', [u.id]);
    const r = await api('POST', '/auth/login', { correo: u.correo, contrasena: CONTRASENA });
    expect(r.s).toBe(401);
    expect(r.j.mensaje).toBe('Correo o contraseña incorrectos');
  });

  it('registrar de nuevo el correo de un eliminado → 409 (UNIQUE global)', async () => {
    expect((await api('POST', '/auth/registro', { correo: u.correo, contrasena: CONTRASENA, nombres: 'Otra', aceptaPoliticaDatos: true })).s).toBe(409);
  });
});
