import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { crearGasto, crearHogar, registrar, unir, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';
import { diasEntre, hoyEnZona } from '../../src/utils/fechas.js';

describe('categorías y servicios recurrentes', () => {
  let ctx: Contexto;
  let api: Cliente;
  let A: Usuario, L: Usuario;
  let H: string;
  let cat: Record<string, string>;
  let C: string, S: string;
  let mascotas: any, luz: any, gas: any;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    A = await registrar(api, 'Ana');
    L = await registrar(api, 'Lucas');
    const h = await crearHogar(api, A, 'Casa catálogos');
    H = h.id;
    cat = h.cats;
    await unir(api, H, A, L, 4); // LECTOR
    C = `/hogares/${H}/categorias`;
    S = `/hogares/${H}/servicios-recurrentes`;
  });
  afterAll(() => ctx.cerrar());

  describe('categorías', () => {
    it('lista las 7 por defecto, por tipo y nombre', async () => {
      const x = await api('GET', C, undefined, A.tok);
      expect(x.s).toBe(200);
      expect(x.j.map((c: any) => `${c.tipo[0]}:${c.nombre}`).join(', ')).toBe('S:Administración, S:Agua, S:Gas, S:Internet, S:Luz, M:Mercado, O:Otros');
    });

    it('crear "Mascotas" (OTRO) → 201; duplicarla con espacios y minúsculas → 409 CATEGORIA_DUPLICADA', async () => {
      const x = await api('POST', C, { nombre: 'Mascotas', tipo: 'OTRO' }, A.tok);
      mascotas = x.j;
      expect(x.s).toBe(201);
      expect(mascotas).toMatchObject({ nombre: 'Mascotas', icono: null });
      const d = await api('POST', C, { nombre: '  mascotas ', tipo: 'OTRO' }, A.tok);
      expect(d.s).toBe(409);
      expect(d.j.codigo).toBe('CATEGORIA_DUPLICADA');
    });

    it('inactivarla → 204 y sale de la lista; volver a crearla REACTIVA la misma con el icono nuevo', async () => {
      expect((await api('DELETE', `${C}/${mascotas.id}`, undefined, A.tok)).s).toBe(204);
      expect((await api('GET', C, undefined, A.tok)).j).toHaveLength(7);
      const x = await api('POST', C, { nombre: 'Mascotas', tipo: 'OTRO', icono: 'paw' }, A.tok);
      expect(x.s).toBe(200);
      expect(x.j).toMatchObject({ id: mascotas.id, icono: 'paw' });
      expect((await api('GET', C, undefined, A.tok)).j).toHaveLength(8);
    });

    it('renombrar a "LUZ" (existe "Luz") → 409; cambiar el tipo → 400; renombrar → 200', async () => {
      expect((await api('PATCH', `${C}/${mascotas.id}`, { nombre: 'LUZ' }, A.tok)).s).toBe(409);
      const t = await api('PATCH', `${C}/${mascotas.id}`, { tipo: 'SERVICIO' }, A.tok);
      expect(t.s).toBe(400);
      expect(t.j.detalles[0].campo).toBe('tipo');
      const x = await api('PATCH', `${C}/${mascotas.id}`, { nombre: 'Mascotas y plantas' }, A.tok);
      expect(x.s).toBe(200);
      expect(x.j.nombre).toBe('Mascotas y plantas');
    });
  });

  describe('servicios recurrentes', () => {
    const crearServ = (b: object) => api('POST', S, b, A.tok);

    it('crear Luz, Agua, Gas, Administración e Internet → 201 (recordatorio por defecto 3)', async () => {
      const x = await crearServ({ categoriaId: cat.Luz, nombre: 'Luz', proveedor: 'Air-e', diaVencimiento: 20 });
      luz = x.j;
      expect(x.s).toBe(201);
      expect(luz.diasRecordatorio).toBe(3);
      expect(luz.categoria.nombre).toBe('Luz');
      expect((await crearServ({ categoriaId: cat.Agua, nombre: 'Agua', proveedor: 'Triple A', diaVencimiento: 18 })).s).toBe(201);
      const g = await crearServ({ categoriaId: cat.Gas, nombre: 'Gas', proveedor: 'Gases del Caribe', diaVencimiento: 15 });
      gas = g.j;
      expect(g.s).toBe(201);
      expect((await crearServ({ categoriaId: cat['Administración'], nombre: 'Administración', diaVencimiento: 5 })).s).toBe(201);
      expect((await crearServ({ categoriaId: cat.Internet, nombre: 'Internet', diaVencimiento: 31 })).s).toBe(201);
    });

    it('categoría "Mercado" → 400 CATEGORIA_INVALIDA; duplicado " LUZ " → 409; día 32 → 400', async () => {
      const m = await crearServ({ categoriaId: cat.Mercado, nombre: 'Súper', diaVencimiento: 1 });
      expect(m.s).toBe(400);
      expect(m.j.codigo).toBe('CATEGORIA_INVALIDA');
      const d = await crearServ({ categoriaId: cat.Luz, nombre: ' LUZ ', diaVencimiento: 1 });
      expect(d.s).toBe(409);
      expect(d.j.codigo).toBe('SERVICIO_DUPLICADO');
      expect((await crearServ({ categoriaId: cat.Luz, nombre: 'X', diaVencimiento: 32 })).s).toBe(400);
    });

    it('febrero 2026: ordenado por vencimiento, Internet vence el 28 y Luz aparece pagada', async () => {
      await crearGasto(api, H, A.tok, { categoriaId: cat.Luz, servicioRecurrenteId: luz.id, valorCop: 185000, fechaGasto: '2026-02-21', periodo: '2026-02' });
      const x = await api('GET', `${S}?periodo=2026-02`, undefined, A.tok);
      expect(x.s).toBe(200);
      const resumen = x.j.servicios.map((s: any) => `${s.nombre}:${s.fechaVencimiento.slice(8)}${s.pagado ? '✓' : ''}`).join(', ');
      expect(resumen).toBe('Administración:05, Gas:15, Agua:18, Luz:20✓, Internet:28');
      expect(x.j.servicios.find((s: any) => s.nombre === 'Internet').fechaVencimiento).toBe('2026-02-28');
      const luzFeb = x.j.servicios.find((s: any) => s.nombre === 'Luz');
      expect(luzFeb).toMatchObject({ pagado: true, valorCop: 185000 });
      expect(luzFeb.pagadoPor.nombres).toBe('Ana');
      expect(luzFeb.diasParaVencer).toBe(diasEntre(hoyEnZona('America/Bogota'), '2026-02-20'));
      expect(luzFeb.diasParaVencer).toBeLessThan(0);
    });

    it('sin periodo → mes actual en America/Bogota, donde Luz NO está pagada', async () => {
      const hoy = hoyEnZona('America/Bogota');
      const x = await api('GET', S, undefined, A.tok);
      expect(x.j).toMatchObject({ periodo: hoy.slice(0, 7), hoy, zonaHoraria: 'America/Bogota' });
      expect(x.j.servicios.find((s: any) => s.nombre === 'Luz').pagado).toBe(false);
    });

    it('periodo 2026-13 → 400; query con parámetro de más → 400', async () => {
      expect((await api('GET', `${S}?periodo=2026-13`, undefined, A.tok)).s).toBe(400);
      expect((await api('GET', `${S}?periodo=2026-02&x=1`, undefined, A.tok)).s).toBe(400);
    });

    it('inactivar la categoría "Luz" (la usa un servicio) → 409 CATEGORIA_EN_USO con la lista', async () => {
      const x = await api('DELETE', `${C}/${cat.Luz}`, undefined, A.tok);
      expect(x.s).toBe(409);
      expect(x.j.codigo).toBe('CATEGORIA_EN_USO');
      expect(x.j.detalles.servicios[0].nombre).toBe('Luz');
    });

    it('editar Luz (día 22) → 200; a categoría "Mercado" → 400', async () => {
      const x = await api('PATCH', `${S}/${luz.id}`, { diaVencimiento: 22, proveedor: 'Air-e S.A.S.' }, A.tok);
      expect(x.s).toBe(200);
      expect(x.j).toMatchObject({ diaVencimiento: 22, proveedor: 'Air-e S.A.S.' });
      expect((await api('PATCH', `${S}/${luz.id}`, { categoriaId: cat.Mercado }, A.tok)).s).toBe(400);
    });

    it('inactivar Gas → 204, sale de la lista y su categoría ya se puede inactivar', async () => {
      expect((await api('DELETE', `${S}/${gas.id}`, undefined, A.tok)).s).toBe(204);
      expect((await api('GET', S, undefined, A.tok)).j.servicios.some((s: any) => s.nombre === 'Gas')).toBe(false);
      expect((await api('DELETE', `${C}/${cat.Gas}`, undefined, A.tok)).s).toBe(204);
    });
  });

  describe('permisos y validaciones', () => {
    it('LECTOR: crear servicio o categoría → 403; listar ambos → 200', async () => {
      expect((await api('POST', S, { categoriaId: cat.Agua, nombre: 'Agua 2', diaVencimiento: 3 }, L.tok)).s).toBe(403);
      expect((await api('POST', C, { nombre: 'Hack', tipo: 'OTRO' }, L.tok)).s).toBe(403);
      expect((await api('GET', S, undefined, L.tok)).s).toBe(200);
      expect((await api('GET', C, undefined, L.tok)).s).toBe(200);
    });

    it('sin token → 401; hogar ajeno → 403; categoriaId que no es uuid → 400', async () => {
      expect((await api('GET', C)).s).toBe(401);
      expect((await api('GET', `/hogares/${randomUUID()}/categorias`, undefined, A.tok)).s).toBe(403);
      expect((await api('PATCH', `${C}/abc`, { nombre: 'x' }, A.tok)).s).toBe(400);
    });

    it('auditoría de categorías y servicios', async () => {
      const filas = await sql<{ accion: string; n: number }>('SELECT accion, count(*)::int AS n FROM auditoria WHERE hogar_id = $1 GROUP BY accion', [H]);
      const cuenta = Object.fromEntries(filas.map((f) => [f.accion, f.n]));
      expect(cuenta).toMatchObject({
        CREAR_CATEGORIA: 1,
        REACTIVAR_CATEGORIA: 1,
        INACTIVAR_CATEGORIA: 2,
        CREAR_SERVICIO: 5,
        EDITAR_SERVICIO: 1,
        INACTIVAR_SERVICIO: 1,
      });
      expect(cuenta.EDITAR_CATEGORIA).toBeGreaterThanOrEqual(1);
    });
  });
});
