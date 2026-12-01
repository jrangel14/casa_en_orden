import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { registrar, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

const pct = (h: any) => h.miembros.map((m: any) => `${m.nombres}:${m.rol.codigo}:${m.porcentajeBps}`).join(', ');
const suma = (h: any) => h.miembros.reduce((s: number, m: any) => s + m.porcentajeBps, 0);

describe('hogares, invitaciones y miembros', () => {
  let ctx: Contexto;
  let api: Cliente;
  let A: Usuario, B: Usuario, C: Usuario, D: Usuario;
  let H: string;
  let inv1: any, invCorreo: any;
  let tercero: Usuario, sobra: Usuario;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    [A, B, C, D] = [await registrar(api, 'Ana'), await registrar(api, 'Beto'), await registrar(api, 'Caro'), await registrar(api, 'Dani')];
  });
  afterAll(() => ctx.cerrar());

  describe('flujo principal', () => {
    it('A crea el hogar → 201, propietario al 100 %, 7 categorías por defecto y hogar predeterminado', async () => {
      const x = await api('POST', '/hogares', { nombre: 'Casa de prueba' }, A.tok);
      expect(x.s).toBe(201);
      H = x.j.id;
      expect(pct(x.j)).toBe('Ana:PROPIETARIO:10000');
      const cats = await sql<{ nombre: string; tipo: string }>('SELECT nombre, tipo FROM categorias WHERE hogar_id = $1 ORDER BY tipo, nombre', [H]);
      expect(cats.map((c) => `${c.nombre}(${c.tipo})`)).toEqual([
        'Administración(SERVICIO)', 'Agua(SERVICIO)', 'Gas(SERVICIO)', 'Internet(SERVICIO)', 'Luz(SERVICIO)', 'Mercado(MERCADO)', 'Otros(OTRO)',
      ]);
      const [p] = await sql<{ hogar_predeterminado_id: string }>('SELECT hogar_predeterminado_id FROM perfiles WHERE usuario_id = $1', [A.id]);
      expect(p!.hogar_predeterminado_id).toBe(H);
    });

    it('GET /hogares de A → 1 hogar con rol PROPIETARIO y sus 17 permisos', async () => {
      const x = await api('GET', '/hogares', undefined, A.tok);
      expect(x.s).toBe(200);
      expect(x.j).toHaveLength(1);
      expect(x.j[0].rol.codigo).toBe('PROPIETARIO');
      expect(x.j[0].permisos).toHaveLength(17);
    });

    it('A invita (rol por defecto MIEMBRO) → 201 con código de 8 del alfabeto sin 0/O/1/I', async () => {
      const x = await api('POST', `/hogares/${H}/invitaciones`, {}, A.tok);
      inv1 = x.j;
      expect(x.s).toBe(201);
      expect(inv1.codigo).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
      expect(inv1.rol.codigo).toBe('MIEMBRO');
    });

    it('B se une con el código en minúsculas y con espacios → 200; ve el hogar con los dos al 50 %', async () => {
      const x = await api('POST', '/hogares/unirse', { codigo: ` ${inv1.codigo.toLowerCase()} ` }, B.tok);
      expect(x.s).toBe(200);
      const v = await api('GET', `/hogares/${H}`, undefined, B.tok);
      expect(v.s).toBe(200);
      expect(pct(v.j)).toBe('Ana:PROPIETARIO:5000, Beto:MIEMBRO:5000');
    });

    it('B (MIEMBRO) intenta editar el hogar → 403', async () => {
      const x = await api('PATCH', `/hogares/${H}`, { nombre: 'Hackeado' }, B.tok);
      expect(x.s).toBe(403);
    });
  });

  describe('invitaciones', () => {
    it('reusar el mismo código → 409 INVITACION_USADA', async () => {
      expect((await api('POST', '/hogares/unirse', { codigo: inv1.codigo }, C.tok)).j.codigo).toBe('INVITACION_USADA');
    });

    it('invitar como PROPIETARIO (rolId 1) → 400; un MIEMBRO invitando como ADMINISTRADOR → 403', async () => {
      expect((await api('POST', `/hogares/${H}/invitaciones`, { rolId: 1 }, A.tok)).s).toBe(400);
      expect((await api('POST', `/hogares/${H}/invitaciones`, { rolId: 2 }, B.tok)).s).toBe(403);
    });

    it('un MIEMBRO invita como LECTOR a un correo → 201 con el correo en minúsculas', async () => {
      const x = await api('POST', `/hogares/${H}/invitaciones`, { rolId: 4, correo: 'OTRA.Persona@Ejemplo.com' }, B.tok);
      invCorreo = x.j;
      expect(x.s).toBe(201);
      expect(x.j.correo).toBe('otra.persona@ejemplo.com');
    });

    it('invitar por correo a quien ya es miembro → 409 YA_ES_MIEMBRO', async () => {
      expect((await api('POST', `/hogares/${H}/invitaciones`, { correo: B.correo }, A.tok)).j.codigo).toBe('YA_ES_MIEMBRO');
    });

    it('usar una invitación para otro correo → 403; código inexistente → 404; caracteres excluidos → 400', async () => {
      expect((await api('POST', '/hogares/unirse', { codigo: invCorreo.codigo }, C.tok)).j.codigo).toBe('INVITACION_DE_OTRO_CORREO');
      expect((await api('POST', '/hogares/unirse', { codigo: 'ZZZZZZZZ' }, C.tok)).j.codigo).toBe('INVITACION_INVALIDA');
      expect((await api('POST', '/hogares/unirse', { codigo: 'ABCD0O1I' }, C.tok)).s).toBe(400);
    });

    it('C y D usan el mismo código A LA VEZ → uno 200 y otro 409 INVITACION_USADA', async () => {
      const inv2 = (await api('POST', `/hogares/${H}/invitaciones`, { rolId: 4 }, A.tok)).j;
      const [uC, uD] = await Promise.all([
        api('POST', '/hogares/unirse', { codigo: inv2.codigo }, C.tok),
        api('POST', '/hogares/unirse', { codigo: inv2.codigo }, D.tok),
      ]);
      expect([uC.s, uD.s].sort()).toEqual([200, 409]);
      tercero = uC.s === 200 ? C : D;
      sobra = uC.s === 200 ? D : C;
    });

    it('3 miembros en IGUAL → 3334/3333/3333 (residuo al propietario)', async () => {
      const x = await api('GET', `/hogares/${H}`, undefined, A.tok);
      expect(x.j.miembros.map((m: any) => m.porcentajeBps)).toEqual([3334, 3333, 3333]);
    });

    it('listar invitaciones → solo las vigentes; revocar → 204; revocar otra vez → 404; usar la revocada → 404', async () => {
      const x = await api('GET', `/hogares/${H}/invitaciones`, undefined, A.tok);
      expect(x.j.map((i: any) => i.id)).toEqual([invCorreo.id]);
      expect((await api('DELETE', `/hogares/${H}/invitaciones/${invCorreo.id}`, undefined, A.tok)).s).toBe(204);
      expect((await api('DELETE', `/hogares/${H}/invitaciones/${invCorreo.id}`, undefined, A.tok)).j.codigo).toBe('INVITACION_NO_VIGENTE');
      expect((await api('POST', '/hogares/unirse', { codigo: invCorreo.codigo }, sobra.tok)).j.codigo).toBe('INVITACION_INVALIDA');
    });

    it('un LECTOR no puede invitar → 403', async () => {
      expect((await api('POST', `/hogares/${H}/invitaciones`, {}, tercero.tok)).s).toBe(403);
    });
  });

  describe('miembros y porcentajes', () => {
    it('porcentaje en modo IGUAL → 409 MODO_REPARTO_IGUAL', async () => {
      expect((await api('PATCH', `/hogares/${H}/miembros/${B.id}`, { porcentajeBps: 4000 }, A.tok)).j.codigo).toBe('MODO_REPARTO_IGUAL');
    });

    it('pasar a PERSONALIZADO conserva los porcentajes', async () => {
      const x = await api('PATCH', `/hogares/${H}`, { modoReparto: 'PERSONALIZADO' }, A.tok);
      expect(x.j.modoReparto).toBe('PERSONALIZADO');
      expect(x.j.miembros.map((m: any) => m.porcentajeBps)).toEqual([3334, 3333, 3333]);
    });

    it('B → 40 %: el propietario absorbe la diferencia (suma 10000); B → 90 % no cabe → 400', async () => {
      const x = await api('PATCH', `/hogares/${H}/miembros/${B.id}`, { porcentajeBps: 4000 }, A.tok);
      expect(x.s).toBe(200);
      expect(suma(x.j)).toBe(10000);
      expect(pct(x.j)).toContain('Ana:PROPIETARIO:2667');
      const y = await api('PATCH', `/hogares/${H}/miembros/${B.id}`, { porcentajeBps: 9000 }, A.tok);
      expect(y.s).toBe(400);
      expect(y.j.codigo).toBe('PORCENTAJES_INVALIDOS');
    });

    it('roles: subir a ADMINISTRADOR → 200; asignar PROPIETARIO → 400; tocar al propietario → 403; LECTOR gestionando → 403', async () => {
      const x = await api('PATCH', `/hogares/${H}/miembros/${B.id}`, { rolId: 2 }, A.tok);
      expect(x.j.miembros.find((m: any) => m.usuarioId === B.id).rol.codigo).toBe('ADMINISTRADOR');
      expect((await api('PATCH', `/hogares/${H}/miembros/${B.id}`, { rolId: 1 }, A.tok)).s).toBe(400);
      expect((await api('PATCH', `/hogares/${H}/miembros/${A.id}`, { rolId: 2 }, A.tok)).s).toBe(403);
      expect((await api('PATCH', `/hogares/${H}/miembros/${B.id}`, { rolId: 3 }, tercero.tok)).s).toBe(403);
    });

    it('el propietario no se puede retirar ni salir → 403', async () => {
      expect((await api('DELETE', `/hogares/${H}/miembros/${A.id}`, undefined, B.tok)).s).toBe(403);
      expect((await api('POST', `/hogares/${H}/salir`, undefined, A.tok)).s).toBe(403);
    });

    it('el LECTOR sale → 204; en PERSONALIZADO su parte pasa al propietario; su hogar predeterminado queda vacío', async () => {
      expect((await api('POST', `/hogares/${H}/salir`, undefined, tercero.tok)).s).toBe(204);
      const x = await api('GET', `/hogares/${H}`, undefined, A.tok);
      expect(x.j.miembros).toHaveLength(2);
      expect(suma(x.j)).toBe(10000);
      const [m] = await sql<{ estado: number; fecha_retiro: Date | null }>('SELECT estado, fecha_retiro FROM miembros_hogar WHERE hogar_id = $1 AND usuario_id = $2', [H, tercero.id]);
      expect(m!.estado).toBe(-1);
      expect(m!.fecha_retiro).not.toBeNull();
      const [p] = await sql<{ hogar_predeterminado_id: string | null }>('SELECT hogar_predeterminado_id FROM perfiles WHERE usuario_id = $1', [tercero.id]);
      expect(p!.hogar_predeterminado_id).toBeNull();
    });

    it('volver a IGUAL → 5000/5000', async () => {
      const x = await api('PATCH', `/hogares/${H}`, { modoReparto: 'IGUAL' }, A.tok);
      expect(x.j.miembros.map((m: any) => m.porcentajeBps)).toEqual([5000, 5000]);
      expect((await api('PATCH', `/hogares/${H}/miembros/${B.id}`, { rolId: 3 }, A.tok)).s).toBe(200);
    });

    it('A retira a B → 204: queda A al 100 % y B ya no ve el hogar', async () => {
      expect((await api('DELETE', `/hogares/${H}/miembros/${B.id}`, undefined, A.tok)).s).toBe(204);
      expect(pct((await api('GET', `/hogares/${H}`, undefined, A.tok)).j)).toBe('Ana:PROPIETARIO:10000');
      expect((await api('GET', `/hogares/${H}`, undefined, B.tok)).s).toBe(403);
      expect((await api('GET', '/hogares', undefined, B.tok)).j).toEqual([]);
    });

    it('B vuelve a unirse: se REACTIVA su misma fila (sin duplicar) y queda al 50 %', async () => {
      const inv3 = (await api('POST', `/hogares/${H}/invitaciones`, {}, A.tok)).j;
      const x = await api('POST', '/hogares/unirse', { codigo: inv3.codigo }, B.tok);
      expect(x.s).toBe(200);
      expect(pct(x.j)).toBe('Ana:PROPIETARIO:5000, Beto:MIEMBRO:5000');
      const filas = await sql('SELECT 1 FROM miembros_hogar WHERE hogar_id = $1 AND usuario_id = $2', [H, B.id]);
      expect(filas).toHaveLength(1);
    });
  });

  describe('validaciones de acceso', () => {
    it('hogarId que no es uuid → 400; hogar ajeno → 403; sin token → 401', async () => {
      expect((await api('GET', '/hogares/abc', undefined, A.tok)).s).toBe(400);
      expect((await api('GET', `/hogares/${randomUUID()}`, undefined, A.tok)).s).toBe(403);
      expect((await api('GET', '/hogares')).s).toBe(401);
    });

    it('auditoría del hogar con las acciones de hogares, invitaciones y miembros', async () => {
      const acciones = (await sql<{ accion: string }>('SELECT DISTINCT accion FROM auditoria WHERE hogar_id = $1', [H])).map((a) => a.accion);
      for (const a of ['CREAR_HOGAR', 'CREAR_INVITACION', 'UNIRSE_HOGAR', 'REVOCAR_INVITACION', 'EDITAR_HOGAR', 'EDITAR_MIEMBRO', 'SALIR_HOGAR', 'RETIRAR_MIEMBRO']) {
        expect(acciones).toContain(a);
      }
    });
  });
});
