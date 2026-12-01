import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearContexto, type Cliente, type Contexto } from '../helpers/contexto.js';
import { crearGasto, crearHogar, hoyYManana, registrar, type HogarCreado, type Usuario } from '../helpers/datos.js';
import { sql } from '../helpers/sql.js';

const saldoDe = (s: any, u: Usuario) => s.miembros.find((m: any) => m.usuarioId === u.id)?.saldoCop;

describe('saldos y liquidaciones', () => {
  let ctx: Contexto;
  let api: Cliente;
  let A: Usuario, B: Usuario, C: Usuario;
  let H: HogarCreado;
  let S: string, L: string;
  let H2: HogarCreado;
  let L2: string;

  beforeAll(async () => {
    ctx = await crearContexto();
    api = ctx.api;
    [A, B, C] = [await registrar(api, 'Ana'), await registrar(api, 'Beto'), await registrar(api, 'Caro')];
    H = await crearHogar(api, A, 'Casa saldos', [B]);
    S = `/hogares/${H.id}/saldos`;
    L = `/hogares/${H.id}/liquidaciones`;
  });
  afterAll(() => ctx.cerrar());

  describe('1–4. hogar de dos (modo IGUAL)', () => {
    let liqExceso: any;

    it('gasto de 200.000 pagado por B → A −100.000, B +100.000', async () => {
      await crearGasto(api, H.id, B.tok, { categoriaId: H.cats.Mercado, valorCop: 200000, fechaGasto: '2026-11-20' });
      const x = await api('GET', S, undefined, A.tok);
      expect(saldoDe(x.j, A)).toBe(-100000);
      expect(saldoDe(x.j, B)).toBe(100000);
      expect(x.j.transferenciasSugeridas).toEqual([expect.objectContaining({ deUsuarioId: A.id, paraUsuarioId: B.id, valorCop: 100000, deNombres: 'Ana' })]);
      expect(x.j.resumen).toBe('Ana le debe $100.000 a Beto');
      for (const k of ['pagadoCop', 'leCorrespondeCop', 'entregadoCop', 'recibidoCop']) expect(x.j.miembros[0]).toHaveProperty(k);
    });

    it('A liquida 100.000 a B → 201, ambos en 0 y "Están a paz y salvo"; fecha por defecto = hoy en Bogotá', async () => {
      const x = await api('POST', L, { paraUsuarioId: B.id, valorCop: 100000, nota: 'Nequi' }, A.tok);
      expect(x.s).toBe(201);
      expect(x.j.liquidacion.de.nombres).toBe('Ana');
      expect(x.j.liquidacion.para.nombres).toBe('Beto');
      expect(x.j.liquidacion.nota).toBe('Nequi');
      expect(saldoDe(x.j.saldos, A)).toBe(0);
      expect(saldoDe(x.j.saldos, B)).toBe(0);
      expect(x.j.saldos.resumen).toBe('Están a paz y salvo');
      expect(x.j.advertencia).toBeFalsy();
      expect(x.j.liquidacion.fechaLiquidacion).toBe(hoyYManana().hoy);
    });

    it('pago mayor que la deuda → 201 con advertencia y saldos invertidos', async () => {
      await crearGasto(api, H.id, B.tok, { categoriaId: H.cats.Mercado, valorCop: 200000, fechaGasto: '2026-11-25' });
      const x = await api('POST', L, { paraUsuarioId: B.id, valorCop: 150000 }, A.tok);
      liqExceso = x.j.liquidacion;
      expect(x.s).toBe(201);
      expect(x.j.advertencia).toBe('El pago supera la deuda; ahora Beto le debe $50.000 a Ana');
      expect(saldoDe(x.j.saldos, A)).toBe(50000);
      expect(saldoDe(x.j.saldos, B)).toBe(-50000);
    });

    it('anular → 204, el saldo vuelve; anularla otra vez → 404; auditoría', async () => {
      expect((await api('DELETE', `${L}/${liqExceso.id}`, undefined, A.tok)).s).toBe(204);
      const x = await api('GET', S, undefined, A.tok);
      expect(saldoDe(x.j, A)).toBe(-100000);
      expect(saldoDe(x.j, B)).toBe(100000);
      expect((await api('DELETE', `${L}/${liqExceso.id}`, undefined, A.tok)).s).toBe(404);
      const filas = await sql<{ accion: string; n: number }>(
        `SELECT accion, count(*)::int AS n FROM auditoria WHERE hogar_id = $1 AND accion IN ('CREAR_LIQUIDACION', 'ANULAR_LIQUIDACION') GROUP BY accion`,
        [H.id],
      );
      expect(Object.fromEntries(filas.map((f) => [f.accion, f.n]))).toEqual({ CREAR_LIQUIDACION: 2, ANULAR_LIQUIDACION: 1 });
    });
  });

  describe('5–6. hogar de tres', () => {
    beforeAll(async () => {
      H2 = await crearHogar(api, A, 'Casa de tres', [B, C]);
      L2 = `/hogares/${H2.id}/liquidaciones`;
    });

    it('un MIEMBRO no registra una liquidación entre otros dos (403); el PROPIETARIO sí (201)', async () => {
      expect((await api('POST', L2, { deUsuarioId: A.id, paraUsuarioId: C.id, valorCop: 1000 }, B.tok)).s).toBe(403);
      const ajena = await api('POST', L2, { deUsuarioId: B.id, paraUsuarioId: C.id, valorCop: 1000 }, A.tok);
      expect(ajena.s).toBe(201);
      expect((await api('DELETE', `${L2}/${ajena.j.liquidacion.id}`, undefined, B.tok)).s).toBe(403);
      expect((await api('DELETE', `${L2}/${ajena.j.liquidacion.id}`, undefined, A.tok)).s).toBe(204);
    });

    it('gastos cruzados: los saldos suman 0 y pagar lo sugerido (≤ 2 pagos) deja a los 3 en paz y salvo', async () => {
      await crearGasto(api, H2.id, A.tok, { categoriaId: H2.cats.Mercado, valorCop: 90000, fechaGasto: '2026-11-10' });
      await crearGasto(api, H2.id, B.tok, { categoriaId: H2.cats.Agua, valorCop: 30001, fechaGasto: '2026-11-11' });
      await crearGasto(api, H2.id, C.tok, { categoriaId: H2.cats.Otros, valorCop: 15000, fechaGasto: '2026-11-12' });
      let x = await api('GET', `/hogares/${H2.id}/saldos`, undefined, A.tok);
      expect(x.j.miembros.reduce((s: number, m: any) => s + m.saldoCop, 0)).toBe(0);
      const t = x.j.transferenciasSugeridas;
      expect(t.length).toBeGreaterThanOrEqual(1);
      expect(t.length).toBeLessThanOrEqual(2);
      for (const tr of t) {
        const quien = [A, B, C].find((u) => u.id === tr.deUsuarioId)!;
        expect((await api('POST', L2, { paraUsuarioId: tr.paraUsuarioId, valorCop: tr.valorCop }, quien.tok)).s).toBe(201);
      }
      x = await api('GET', `/hogares/${H2.id}/saldos`, undefined, A.tok);
      expect(x.j.miembros.every((m: any) => m.saldoCop === 0)).toBe(true);
      expect(x.j.resumen).toBe('Están a paz y salvo');
    });
  });

  describe('7. saldo mensual', () => {
    let H3: HogarCreado;
    let x: any;
    const fila = (periodo: string, u: Usuario) => x.j.periodos.find((p: any) => p.periodo === periodo).miembros.find((m: any) => m.usuarioId === u.id);

    beforeAll(async () => {
      H3 = await crearHogar(api, A, 'Casa mensual', [B]);
      await crearGasto(api, H3.id, A.tok, { categoriaId: H3.cats.Mercado, valorCop: 100000, fechaGasto: '2026-10-15' });
      await crearGasto(api, H3.id, B.tok, { categoriaId: H3.cats.Mercado, valorCop: 60000, fechaGasto: '2026-11-15' });
      await api('POST', `/hogares/${H3.id}/liquidaciones`, { paraUsuarioId: A.id, valorCop: 20000, fechaLiquidacion: '2026-11-28' }, B.tok);
    });

    it('septiembre a diciembre: 4 periodos con movimiento y acumulado', async () => {
      x = await api('GET', `/hogares/${H3.id}/saldos/mensual?desde=2026-09&hasta=2026-12`, undefined, A.tok);
      expect(x.s).toBe(200);
      expect(x.j.periodos.map((p: any) => p.periodo)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
      expect(fila('2026-09', A)).toMatchObject({ movimientoCop: 0, acumuladoCop: 0 });
      expect(fila('2026-10', A).movimientoCop).toBe(50000);
      expect(fila('2026-10', B).acumuladoCop).toBe(-50000);
      // Noviembre: A corresponde 30.000 y recibe 20.000; B paga 60.000 − 30.000 y entrega 20.000.
      expect(fila('2026-11', A)).toMatchObject({ movimientoCop: -50000, recibidoCop: 20000, acumuladoCop: 0 });
      expect(fila('2026-11', B)).toMatchObject({ movimientoCop: 50000, acumuladoCop: 0 });
      expect(fila('2026-12', A).acumuladoCop).toBe(0);
      expect(fila('2026-12', B).acumuladoCop).toBe(0);
    });

    it('desde noviembre: el acumulado parte del saldo de octubre', async () => {
      x = await api('GET', `/hogares/${H3.id}/saldos/mensual?desde=2026-11&hasta=2026-12`, undefined, A.tok);
      expect(fila('2026-11', A)).toMatchObject({ acumuladoCop: 0, movimientoCop: -50000 });
    });

    it('por defecto: últimos 6 meses; más de 24 meses → 400; desde > hasta → 400', async () => {
      expect((await api('GET', `/hogares/${H3.id}/saldos/mensual`, undefined, A.tok)).j.periodos).toHaveLength(6);
      expect((await api('GET', `/hogares/${H3.id}/saldos/mensual?desde=2024-01&hasta=2026-01`, undefined, A.tok)).s).toBe(400);
      expect((await api('GET', `/hogares/${H3.id}/saldos/mensual?desde=2026-12&hasta=2026-01`, undefined, A.tok)).s).toBe(400);
    });

    it('la vista confirma el acumulado actual (todo en 0)', async () => {
      const [v] = await sql<{ s: string }>('SELECT coalesce(sum(abs(saldo_cop)), 0) AS s FROM vw_saldos_miembros WHERE hogar_id = $1', [H3.id]);
      expect(Number(v!.s)).toBe(0);
    });
  });

  describe('8. validaciones', () => {
    it('fecha futura (mañana) → 400 FECHA_INVALIDA', async () => {
      const x = await api('POST', L, { paraUsuarioId: B.id, valorCop: 1000, fechaLiquidacion: hoyYManana().manana }, A.tok);
      expect(x.s).toBe(400);
      expect(x.j.codigo).toBe('FECHA_INVALIDA');
    });

    it('mismo usuario en "de" y "para" → 400 LIQUIDACION_INVALIDA', async () => {
      const x = await api('POST', L, { deUsuarioId: A.id, paraUsuarioId: A.id, valorCop: 1000 }, A.tok);
      expect(x.s).toBe(400);
      expect(x.j.codigo).toBe('LIQUIDACION_INVALIDA');
    });

    it('valor 0, valor > 100.000.000 y nota de 256 caracteres → 400', async () => {
      expect((await api('POST', L, { paraUsuarioId: B.id, valorCop: 0 }, A.tok)).s).toBe(400);
      expect((await api('POST', L, { paraUsuarioId: B.id, valorCop: 100_000_001 }, A.tok)).s).toBe(400);
      expect((await api('POST', L, { paraUsuarioId: B.id, valorCop: 1000, nota: 'x'.repeat(256) }, A.tok)).s).toBe(400);
    });

    it('para alguien que no es miembro → 400 MIEMBRO_INVALIDO', async () => {
      expect((await api('POST', L, { paraUsuarioId: C.id, valorCop: 1000 }, A.tok)).j.codigo).toBe('MIEMBRO_INVALIDO');
    });
  });

  describe('listado de liquidaciones', () => {
    it('hogar de tres: con nombres y paginación', async () => {
      const x = await api('GET', `${L2}?limite=2`, undefined, A.tok);
      expect(x.s).toBe(200);
      expect(x.j.paginacion.total).toBeGreaterThanOrEqual(1);
      expect(x.j.items.every((i: any) => i.de.nombres && i.para.nombres)).toBe(true);
    });

    it('filtro por fechas (hasta hoy) y usuario: las anuladas no aparecen', async () => {
      const x = await api('GET', `${L}?desde=2026-11-01&hasta=${hoyYManana().hoy}&usuarioId=${B.id}`, undefined, A.tok);
      expect(x.j.paginacion.total).toBe(1);
      expect(x.j.items[0].valorCop).toBe(100000);
    });

    it('orden por fecha desc; desde > hasta → 400', async () => {
      const fechas = (await api('GET', `/hogares/${H2.id}/liquidaciones`, undefined, A.tok)).j.items.map((i: any) => i.fechaLiquidacion);
      expect(fechas).toEqual([...fechas].sort().reverse());
      expect((await api('GET', `${L}?desde=2026-12-01&hasta=2026-11-01`, undefined, A.tok)).s).toBe(400);
    });
  });
});
