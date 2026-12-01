import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { crearGasto, crearHogar, crearServicio, hoyYManana, registrar, unir, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

const repartoDe = (g: any): Record<string, number> => Object.fromEntries(g.reparto.map((r: any) => [r.nombres, r.valorCop]));

async function saldos(hogarId: string) {
  const filas = await sql<{ usuario_id: string; saldo_cop: string }>('SELECT usuario_id, saldo_cop FROM vw_saldos_miembros WHERE hogar_id = $1', [hogarId]);
  return Object.fromEntries(filas.map((f) => [f.usuario_id, Number(f.saldo_cop)]));
}

describe('gastos con reparto', () => {
  let ctx: Contexto;
  let api: Cliente;
  let A: Usuario, B: Usuario, L: Usuario, X: Usuario;
  let H: string;
  let G: string;
  let cats: Record<string, string>;
  let luz: any, g1: any, gB: any;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    [A, B, L, X] = [await registrar(api, 'Ana'), await registrar(api, 'Beto'), await registrar(api, 'Lina'), await registrar(api, 'Xavi')];
    // Hogar H: A (propietario) + B (miembro) + L (lector), modo IGUAL.
    const h = await crearHogar(api, A, 'Casa gastos', [B]);
    H = h.id;
    cats = h.cats;
    await unir(api, H, A, L, 4);
    G = `/hogares/${H}/gastos`;
  });
  afterAll(() => ctx.cerrar());

  it('LECTOR: crear gasto → 403; listar (gastos.ver) → 200', async () => {
    expect((await api('POST', G, { categoriaId: '00000000-0000-4000-8000-000000000000', valorCop: 1, fechaGasto: '2026-11-01' }, L.tok)).s).toBe(403);
    expect((await api('GET', G, undefined, L.tok)).s).toBe(200);
    // En IGUAL el lector contaría como miembro activo: sale para que el reparto sea entre A y B.
    expect((await api('POST', `/hogares/${H}/salir`, undefined, L.tok)).s).toBe(204);
    luz = await crearServicio(api, H, A.tok, { categoriaId: cats.Luz, nombre: 'Luz', proveedor: 'Air-e', diaVencimiento: 20 });
  });

  describe('1–3. modos de reparto', () => {
    it('IGUAL: 321.501 pagado por A → A 160.751, B 160.750 (residuo al pagador)', async () => {
      const x = await api('POST', G, { categoriaId: cats.Mercado, valorCop: 321501, fechaGasto: '2026-11-15', comercio: 'Éxito' }, A.tok);
      g1 = x.j;
      expect(x.s).toBe(201);
      expect(repartoDe(g1)).toEqual({ Ana: 160751, Beto: 160750 });
    });

    it('la respuesta trae categoría, pagadoPor y periodo por defecto = mes de la fecha', () => {
      expect(g1.categoria.nombre).toBe('Mercado');
      expect(g1.pagadoPor.nombres).toBe('Ana');
      expect(g1.periodo).toBe('2026-11');
      expect(g1.comercio).toBe('Éxito');
    });

    it('PERSONALIZADO 60/40: 100.000 pagado por B → A 60.000, B 40.000', async () => {
      await api('PATCH', `/hogares/${H}`, { modoReparto: 'PERSONALIZADO' }, A.tok);
      await api('PATCH', `/hogares/${H}/miembros/${B.id}`, { porcentajeBps: 4000 }, A.tok);
      const x = await api('POST', G, { categoriaId: cats.Agua, valorCop: 100000, fechaGasto: '2026-11-18', pagadoPorId: B.id }, A.tok);
      expect(x.s).toBe(201);
      expect(repartoDe(x.j)).toEqual({ Ana: 60000, Beto: 40000 });
      expect(x.j.pagadoPor.nombres).toBe('Beto');
      await api('PATCH', `/hogares/${H}`, { modoReparto: 'IGUAL' }, A.tok);
    });

    it('manual que no suma el total → 400 REPARTO_INVALIDO con la suma', async () => {
      const x = await api('POST', G, { categoriaId: cats.Otros, valorCop: 50000, fechaGasto: '2026-11-10', reparto: [{ usuarioId: A.id, valorCop: 30000 }, { usuarioId: B.id, valorCop: 10000 }] }, A.tok);
      expect(x.s).toBe(400);
      expect(x.j.codigo).toBe('REPARTO_INVALIDO');
      expect(x.j.detalles.suma).toBe(40000);
    });

    it('manual con un miembro repetido → 400 REPETIDO; con alguien que no es miembro → 400 NO_ES_MIEMBRO', async () => {
      const r = await api('POST', G, { categoriaId: cats.Otros, valorCop: 50000, fechaGasto: '2026-11-10', reparto: [{ usuarioId: A.id, valorCop: 25000 }, { usuarioId: A.id, valorCop: 25000 }] }, A.tok);
      expect(r.s).toBe(400);
      expect(r.j.detalles.tipo).toBe('REPETIDO');
      const n = await api('POST', G, { categoriaId: cats.Otros, valorCop: 50000, fechaGasto: '2026-11-10', reparto: [{ usuarioId: X.id, valorCop: 50000 }] }, A.tok);
      expect(n.s).toBe(400);
      expect(n.j.detalles.tipo).toBe('NO_ES_MIEMBRO');
    });

    it('manual válido → 201', async () => {
      const x = await api('POST', G, { categoriaId: cats.Otros, valorCop: 50000, fechaGasto: '2026-11-10', reparto: [{ usuarioId: A.id, valorCop: 35000 }, { usuarioId: B.id, valorCop: 15000 }] }, A.tok);
      expect(x.s).toBe(201);
      expect(repartoDe(x.j)).toEqual({ Ana: 35000, Beto: 15000 });
    });
  });

  describe('4–5. servicios y categorías', () => {
    it('Luz en 2026-11 → 201; un segundo en el mismo mes → 409 GASTO_SERVICIO_DUPLICADO; con periodo 2026-10 → 201', async () => {
      const x = await api('POST', G, { categoriaId: cats.Luz, servicioRecurrenteId: luz.id, valorCop: 185000, fechaGasto: '2026-11-21' }, A.tok);
      expect(x.s).toBe(201);
      expect(x.j.servicio.nombre).toBe('Luz');
      const d = await api('POST', G, { categoriaId: cats.Luz, servicioRecurrenteId: luz.id, valorCop: 10000, fechaGasto: '2026-11-25' }, B.tok);
      expect(d.s).toBe(409);
      expect(d.j.codigo).toBe('GASTO_SERVICIO_DUPLICADO');
      const o = await api('POST', G, { categoriaId: cats.Luz, servicioRecurrenteId: luz.id, valorCop: 10000, fechaGasto: '2026-11-25', periodo: '2026-10' }, A.tok);
      expect(o.s).toBe(201);
      expect(o.j.periodo).toBe('2026-10');
    });

    it('servicio Luz con categoría Mercado → 400 SERVICIO_CATEGORIA_DISTINTA', async () => {
      const x = await api('POST', G, { categoriaId: cats.Mercado, servicioRecurrenteId: luz.id, valorCop: 1000, fechaGasto: '2026-11-25', periodo: '2026-09' }, A.tok);
      expect(x.s).toBe(400);
      expect(x.j.codigo).toBe('SERVICIO_CATEGORIA_DISTINTA');
    });

    it('categoría de otro hogar → 404', async () => {
      const otro = await crearHogar(api, X, 'Otro hogar');
      expect((await api('POST', G, { categoriaId: Object.values(otro.cats)[0], valorCop: 1000, fechaGasto: '2026-11-25' }, A.tok)).s).toBe(404);
    });
  });

  describe('validaciones de entrada', () => {
    const base = () => ({ categoriaId: cats.Otros, valorCop: 1000, fechaGasto: '2026-11-01' });

    it('fecha futura (mañana en Bogotá) → 400 FECHA_INVALIDA', async () => {
      const x = await api('POST', G, { ...base(), fechaGasto: hoyYManana().manana }, A.tok);
      expect(x.s).toBe(400);
      expect(x.j.codigo).toBe('FECHA_INVALIDA');
    });

    it('fecha anterior a 2020, fecha inexistente, decimales y valor > 100.000.000 → 400', async () => {
      expect((await api('POST', G, { ...base(), fechaGasto: '2019-12-31' }, A.tok)).s).toBe(400);
      expect((await api('POST', G, { ...base(), fechaGasto: '2026-02-30' }, A.tok)).s).toBe(400);
      expect((await api('POST', G, { ...base(), valorCop: 1000.5 }, A.tok)).s).toBe(400);
      expect((await api('POST', G, { ...base(), valorCop: 100_000_001 }, A.tok)).s).toBe(400);
    });

    it('pagadoPorId que no es miembro → 400 PAGADOR_INVALIDO; campo no permitido → 400', async () => {
      expect((await api('POST', G, { ...base(), pagadoPorId: X.id }, A.tok)).j.codigo).toBe('PAGADOR_INVALIDO');
      expect((await api('POST', G, { ...base(), facturaUrl: 'x' }, A.tok)).s).toBe(400);
    });
  });

  describe('6. permisos de edición', () => {
    it('un MIEMBRO no edita ni inactiva el gasto de otro → 403', async () => {
      expect((await api('PATCH', `${G}/${g1.id}`, { nota: 'cambio de B' }, B.tok)).s).toBe(403);
      expect((await api('DELETE', `${G}/${g1.id}`, undefined, B.tok)).s).toBe(403);
    });

    it('un MIEMBRO edita el suyo → 200; el PROPIETARIO (editar_todos) también → 200', async () => {
      gB = await crearGasto(api, H, B.tok, { categoriaId: cats.Otros, valorCop: 20000, fechaGasto: '2026-11-12' });
      const x = await api('PATCH', `${G}/${gB.id}`, { nota: 'mío', comercio: 'Tienda' }, B.tok);
      expect(x.s).toBe(200);
      expect(x.j).toMatchObject({ nota: 'mío', comercio: 'Tienda' });
      expect((await api('PATCH', `${G}/${gB.id}`, { nota: null }, A.tok)).j.nota).toBeNull();
    });
  });

  describe('edición del reparto (UNIQUE que incluye filas inactivas)', () => {
    it('reparto solo a B → la fila de A pasa a estado -1', async () => {
      const x = await api('PATCH', `${G}/${gB.id}`, { reparto: [{ usuarioId: B.id, valorCop: 20000 }] }, A.tok);
      expect(x.s).toBe(200);
      expect(repartoDe(x.j)).toEqual({ Beto: 20000 });
    });

    it('cambiar el valor recalcula IGUAL y REACTIVA la fila de A sin duplicarla', async () => {
      const x = await api('PATCH', `${G}/${gB.id}`, { valorCop: 30001 }, A.tok);
      expect(x.s).toBe(200);
      expect(repartoDe(x.j)).toEqual({ Ana: 15000, Beto: 15001 });
      const filas = await sql<{ estado: number }>('SELECT estado FROM gastos_reparto WHERE gasto_id = $1', [gB.id]);
      expect(filas.map((f) => f.estado)).toEqual([1, 1]);
    });

    it('auditoría EDITAR_GASTO con antes y después', async () => {
      const [aud] = await sql<{ datos: any }>(`SELECT datos FROM auditoria WHERE entidad_id = $1 AND accion = 'EDITAR_GASTO' ORDER BY id DESC LIMIT 1`, [gB.id]);
      expect(aud!.datos.antes.valorCop).toBe(20000);
      expect(aud!.datos.despues.valorCop).toBe(30001);
    });
  });

  describe('7. saldos (vw_saldos_miembros)', () => {
    let H3: string;
    let gs: any;

    it('100.000 pagado por A → A +50.000, B −50.000; editado a 200.000 → ±100.000', async () => {
      const h3 = await crearHogar(api, A, 'Casa saldos', [B]);
      H3 = h3.id;
      gs = await crearGasto(api, H3, A.tok, { categoriaId: h3.cats.Mercado, valorCop: 100000, fechaGasto: '2026-11-20' });
      expect(await saldos(H3)).toEqual({ [A.id]: 50000, [B.id]: -50000 });
      await api('PATCH', `/hogares/${H3}/gastos/${gs.id}`, { valorCop: 200000 }, A.tok);
      expect(await saldos(H3)).toEqual({ [A.id]: 100000, [B.id]: -100000 });
    });

    it('inactivar el gasto → 204, saldos en 0, ya no se ve (404) y su reparto queda en -1', async () => {
      expect((await api('DELETE', `/hogares/${H3}/gastos/${gs.id}`, undefined, A.tok)).s).toBe(204);
      expect(await saldos(H3)).toEqual({ [A.id]: 0, [B.id]: 0 });
      expect((await api('GET', `/hogares/${H3}/gastos/${gs.id}`, undefined, A.tok)).s).toBe(404);
      const [r] = await sql<{ n: number }>('SELECT count(*)::int AS n FROM gastos_reparto WHERE gasto_id = $1 AND estado = -1', [gs.id]);
      expect(r!.n).toBe(2);
    });
  });

  describe('8. listado, filtros, paginación y totales', () => {
    it('noviembre: 5 gastos activos, totalCop, totales por categoría y orden por fecha desc', async () => {
      const x = await api('GET', `${G}?periodo=2026-11`, undefined, A.tok);
      expect(x.s).toBe(200);
      expect(x.j.paginacion.total).toBe(5);
      expect(x.j.totales.totalCop).toBe(321501 + 100000 + 50000 + 185000 + 30001);
      const porCat = Object.fromEntries(x.j.totales.porCategoria.map((c: any) => [c.nombre, c.totalCop]));
      expect(porCat).toEqual({ Mercado: 321501, Agua: 100000, Luz: 185000, Otros: 80001 });
      const fechas = x.j.items.map((i: any) => i.fechaGasto);
      expect(fechas).toEqual([...fechas].sort().reverse());
      expect(x.j.items.every((i: any) => i.reparto.length > 0 && i.pagadoPor.nombres && i.categoria)).toBe(true);
    });

    it('paginación de 2 en 2: página 2 → 2 items; página 3 → 1 item', async () => {
      const p2 = await api('GET', `${G}?periodo=2026-11&limite=2&pagina=2`, undefined, A.tok);
      expect(p2.j.items).toHaveLength(2);
      expect(p2.j.paginacion).toMatchObject({ total: 5, pagina: 2 });
      expect((await api('GET', `${G}?periodo=2026-11&pagina=3&limite=2`, undefined, A.tok)).j.items).toHaveLength(1);
    });

    it('filtros: tipo=SERVICIO (Agua y Luz), pagadoPorId=B, servicio + periodo 2026-10', async () => {
      const t = await api('GET', `${G}?periodo=2026-11&tipo=SERVICIO`, undefined, A.tok);
      expect(t.j.paginacion.total).toBe(2);
      expect(t.j.totales.totalCop).toBe(285000);
      expect((await api('GET', `${G}?periodo=2026-11&pagadoPorId=${B.id}`, undefined, A.tok)).j.paginacion.total).toBe(2);
      const s = await api('GET', `${G}?periodo=2026-10&servicioRecurrenteId=${luz.id}`, undefined, A.tok);
      expect(s.j.paginacion.total).toBe(1);
      expect(s.j.items[0].servicio.nombre).toBe('Luz');
    });

    it('sin periodo → mes actual en Bogotá; limite > 100 → 400; parámetro de más → 400', async () => {
      expect((await api('GET', G, undefined, A.tok)).j.periodo).toBe(hoyYManana().hoy.slice(0, 7));
      expect((await api('GET', `${G}?limite=101`, undefined, A.tok)).s).toBe(400);
      expect((await api('GET', `${G}?orden=asc`, undefined, A.tok)).s).toBe(400);
    });
  });
});
