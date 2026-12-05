import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { crearGasto, crearHogar, crearServicio, hoyYManana, registrar, unir, type HogarCreado, type Usuario } from '../helpers/datos.js';

describe('panel de inicio (GET /hogares/:hogarId/panel)', () => {
  let ctx: Contexto;
  let api: Cliente;
  let A: Usuario, B: Usuario, L: Usuario, X: Usuario;
  let H: HogarCreado;
  let P: string;
  let luz: any, agua: any;
  let nov: any;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    [A, B, L, X] = [await registrar(api, 'Ana'), await registrar(api, 'Beto'), await registrar(api, 'Lina'), await registrar(api, 'Xavi')];
    H = await crearHogar(api, A, 'Casa panel', [B]); // IGUAL entre A y B
    P = `/hogares/${H.id}/panel`;
    luz = await crearServicio(api, H.id, A.tok, { categoriaId: H.cats.Luz, nombre: 'Luz', diaVencimiento: 20 });
    agua = await crearServicio(api, H.id, A.tok, { categoriaId: H.cats.Agua, nombre: 'Agua', diaVencimiento: 18 });

    // Octubre (mes anterior): 200.000.
    await crearGasto(api, H.id, A.tok, { categoriaId: H.cats.Mercado, valorCop: 200000, fechaGasto: '2026-10-15' });
    // Noviembre: 6 gastos activos (510.000) y uno inactivado que no debe contar.
    const g = (tok: string, categoria: string, valorCop: number, fechaGasto: string, extra: object = {}) =>
      crearGasto(api, H.id, tok, { categoriaId: H.cats[categoria], valorCop, fechaGasto, ...extra });
    await g(A.tok, 'Mercado', 20000, '2026-11-05');
    await g(A.tok, 'Mercado', 300000, '2026-11-10');
    await g(B.tok, 'Luz', 100000, '2026-11-12', { servicioRecurrenteId: luz.id });
    await g(A.tok, 'Otros', 50000, '2026-11-15');
    await g(B.tok, 'Mercado', 30000, '2026-11-20');
    await g(B.tok, 'Otros', 10000, '2026-11-25');
    const borrado = await g(A.tok, 'Otros', 99999, '2026-11-26');
    expect((await api('DELETE', `/hogares/${H.id}/gastos/${borrado.id}`, undefined, A.tok)).s).toBe(204);
  });
  afterAll(() => ctx.cerrar());

  it('hogar sin gastos: todo en 0, sin variación y listas vacías', async () => {
    const vacio = await crearHogar(api, A, 'Casa vacía');
    const x = await api('GET', `/hogares/${vacio.id}/panel?mes=2026-11`, undefined, A.tok);
    expect(x.s).toBe(200);
    expect(x.j).toMatchObject({
      mes: '2026-11',
      totalMesCop: 0,
      totalMesAnteriorCop: 0,
      variacionBps: null,
      porCategoria: [],
      serviciosPorPagar: [],
      ultimosGastos: [],
      miSaldo: { saldoCop: 0, pagadoCop: 0, leCorrespondeCop: 0, entregadoCop: 0, recibidoCop: 0, texto: 'Estás a paz y salvo' },
    });
  });

  describe('noviembre con gastos de 2 miembros', () => {
    beforeAll(async () => {
      nov = (await api('GET', `${P}?mes=2026-11`, undefined, A.tok)).j;
    });

    it('totalMesCop solo con gastos activos y comparación con octubre en puntos básicos', () => {
      expect(nov.totalMesCop).toBe(510000);
      expect(nov.totalMesAnteriorCop).toBe(200000);
      expect(nov.variacionBps).toBe(15500); // (510.000 − 200.000) / 200.000 = +155 %
    });

    it('porCategoria de mayor a menor, con porcentajes que suman 10000', () => {
      expect(nov.porCategoria.map((c: any) => [c.nombre, c.totalCop, c.porcentajeBps])).toEqual([
        ['Mercado', 350000, 6863],
        ['Luz', 100000, 1961],
        ['Otros', 60000, 1176],
      ]);
      expect(nov.porCategoria.reduce((s: number, c: any) => s + c.porcentajeBps, 0)).toBe(10000);
      expect(nov.porCategoria[0].categoriaId).toBe(H.cats.Mercado);
    });

    it('ultimosGastos: los 5 más recientes del mes, del más nuevo al más viejo, sin el inactivado', () => {
      expect(nov.ultimosGastos.map((g: any) => g.fechaGasto)).toEqual(['2026-11-25', '2026-11-20', '2026-11-15', '2026-11-12', '2026-11-10']);
      expect(nov.ultimosGastos[0]).toMatchObject({ valorCop: 10000, pagadoPor: { nombres: 'Beto' } });
      expect(nov.ultimosGastos.every((g: any) => g.reparto.length > 0 && g.categoria)).toBe(true);
    });

    it('miSaldo es el acumulado del que consulta (de la vista), con texto en COP', async () => {
      // Pagado: A 570.000, B 140.000; a cada uno le corresponden 355.000.
      expect(nov.miSaldo).toMatchObject({ saldoCop: 215000, pagadoCop: 570000, leCorrespondeCop: 355000, texto: 'Te deben $215.000' });
      const deB = (await api('GET', `${P}?mes=2026-11`, undefined, B.tok)).j;
      expect(deB.miSaldo).toMatchObject({ saldoCop: -215000, pagadoCop: 140000, texto: 'Debes $215.000' });
      expect(deB.totalMesCop).toBe(510000);
    });

    it('serviciosPorPagar: Agua venció sin pago; Luz se pagó y no aparece', () => {
      expect(nov.serviciosPorPagar).toHaveLength(1);
      expect(nov.serviciosPorPagar[0]).toMatchObject({ id: agua.id, nombre: 'Agua', fechaVencimiento: '2026-11-18', pagado: false, vencido: true });
      expect(nov.serviciosPorPagar[0].diasParaVencer).toBeLessThan(0);
    });
  });

  it('mes actual por defecto (zona del usuario): servicios que vencen en ≤ 7 días o ya vencieron', async () => {
    const { hoy } = hoyYManana();
    const dia = Number(hoy.slice(8));
    const hoyMismo = await crearServicio(api, H.id, A.tok, { categoriaId: H.cats.Internet, nombre: 'Internet', diaVencimiento: dia });
    const x = await api('GET', P, undefined, A.tok);
    expect(x.s).toBe(200);
    expect(x.j).toMatchObject({ mes: hoy.slice(0, 7), hoy, zonaHoraria: 'America/Bogota' });
    const porId = new Map(x.j.serviciosPorPagar.map((s: any) => [s.id, s]));
    expect(porId.get(hoyMismo.id)).toMatchObject({ diasParaVencer: 0, vencido: false });
    // Luz y Agua (sin pago este mes) aparecen solo si vencen en 7 días o menos.
    const todos = (await api('GET', `/hogares/${H.id}/servicios-recurrentes`, undefined, A.tok)).j.servicios;
    for (const s of todos) {
      expect(porId.has(s.id), s.nombre).toBe(!s.pagado && s.diasParaVencer <= 7);
    }
  });

  it('un LECTOR puede ver el panel', async () => {
    await unir(api, H.id, A, L, 4);
    const x = await api('GET', `${P}?mes=2026-11`, undefined, L.tok);
    expect(x.s).toBe(200);
    expect(x.j.totalMesCop).toBe(510000);
    expect(x.j.miSaldo.saldoCop).toBe(0);
  });

  it('un usuario de otro hogar → 403 (como el resto de rutas del hogar); sin token → 401', async () => {
    await crearHogar(api, X, 'Hogar de Xavi');
    const x = await api('GET', P, undefined, X.tok);
    expect(x.s).toBe(403);
    expect((await api('GET', P)).s).toBe(401);
  });

  it('mes inválido, anterior a 2020 o con un parámetro de más → 400', async () => {
    expect((await api('GET', `${P}?mes=2026-13`, undefined, A.tok)).s).toBe(400);
    expect((await api('GET', `${P}?mes=2019-12`, undefined, A.tok)).s).toBe(400);
    expect((await api('GET', `${P}?mes=2026-11&x=1`, undefined, A.tok)).s).toBe(400);
  });
});
