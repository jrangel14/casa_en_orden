import { col, fn, Op } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { Gasto, GastoReparto, Liquidacion, MiembroHogar, Perfil, VwSaldoMiembro } from '../models/index.js';
import { sumarMeses } from '../utils/fechas.js';

export type SaldoMiembroDatos = {
  usuarioId: string;
  nombres: string | null;
  pagadoCop: number;
  leCorrespondeCop: number;
  entregadoCop: number;
  recibidoCop: number;
  saldoCop: number;
};

export type SaldoMensualFila = {
  periodo: string; // 'AAAA-MM'
  usuarioId: string;
  pagadoCop: number;
  leCorrespondeCop: number;
  entregadoCop: number;
  recibidoCop: number;
  movimientoCop: number;
  acumuladoCop: number;
};

type Movimiento = { pagado: number; corresponde: number; entregado: number; recibido: number };

// Las sumas llegan de Postgres como bigint (texto): se convierten a number (seguros hasta 9·10^15).
const n = (v: unknown) => Number(v ?? 0);
const neto = (m: Movimiento) => m.pagado - m.corresponde + m.entregado - m.recibido;

export const saldosRepository = {
  /**
   * Saldo acumulado de cada miembro activo, desde la vista `vw_saldos_miembros` (modelo VwSaldoMiembro):
   * saldo = pagado − le corresponde + entregado − recibido; > 0 le deben, < 0 debe.
   */
  async porMiembro(hogarId: string, { transaction }: OpcionesTx = {}): Promise<SaldoMiembroDatos[]> {
    const filas = await VwSaldoMiembro.findAll({
      where: { hogarId },
      include: [{ model: Perfil.scope('todos'), as: 'perfil', required: false, attributes: ['nombres'] }],
      transaction,
    });
    return filas
      .map((f) => ({
        usuarioId: f.usuarioId,
        nombres: f.perfil?.nombres ?? null,
        pagadoCop: n(f.pagadoCop),
        leCorrespondeCop: n(f.leCorrespondeCop),
        entregadoCop: n(f.entregadoCop),
        recibidoCop: n(f.recibidoCop),
        saldoCop: n(f.saldoCop),
      }))
      .sort((a, b) => b.saldoCop - a.saldoCop || (a.nombres ?? '').localeCompare(b.nombres ?? '', 'es'));
  },

  /**
   * Movimiento por mes y saldo acumulado de cada miembro activo, de `desde` a `hasta` ('AAAA-MM-01').
   * Con modelos Sequelize: 5 consultas FIJAS (no dependen de cuántos meses o miembros haya): pagado y
   * "le corresponde" por `periodo` del gasto, entregado y recibido por el mes de `fecha_liquidacion`, y
   * los miembros activos. El acumulado parte de todo lo anterior a `desde`; los mismos filtros de estado
   * que vw_saldos_miembros, así que en el mes actual coincide con ella.
   */
  async mensual(hogarId: string, desde: string, hasta: string): Promise<SaldoMensualFila[]> {
    const mesSiguiente = `${sumarMeses(hasta.slice(0, 7), 1)}-01`;
    const mesLiquidacion = fn('to_char', col('fecha_liquidacion'), 'YYYY-MM');

    const [pagados, correspondidos, entregados, recibidos, miembros] = await Promise.all([
      Gasto.findAll({
        where: { hogarId, periodo: { [Op.lte]: hasta } },
        attributes: ['pagadoPorId', 'periodo', [fn('sum', col('valor_cop')), 'total']],
        group: ['pagado_por_id', 'periodo'],
        raw: true,
      }) as unknown as Promise<{ pagadoPorId: string; periodo: string; total: string }[]>,
      GastoReparto.findAll({
        where: { hogarId },
        attributes: ['usuarioId', [col('gasto.periodo'), 'periodo'], [fn('sum', col('GastoReparto.valor_cop')), 'total']],
        include: [{ model: Gasto, as: 'gasto', attributes: [], required: true, where: { periodo: { [Op.lte]: hasta } } }],
        group: [col('GastoReparto.usuario_id'), col('gasto.periodo')],
        raw: true,
      }) as unknown as Promise<{ usuarioId: string; periodo: string; total: string }[]>,
      Liquidacion.findAll({
        where: { hogarId, fechaLiquidacion: { [Op.lt]: mesSiguiente } },
        attributes: ['deUsuarioId', [mesLiquidacion, 'mes'], [fn('sum', col('valor_cop')), 'total']],
        group: ['de_usuario_id', mesLiquidacion],
        raw: true,
      }) as unknown as Promise<{ deUsuarioId: string; mes: string; total: string }[]>,
      Liquidacion.findAll({
        where: { hogarId, fechaLiquidacion: { [Op.lt]: mesSiguiente } },
        attributes: ['paraUsuarioId', [mesLiquidacion, 'mes'], [fn('sum', col('valor_cop')), 'total']],
        group: ['para_usuario_id', mesLiquidacion],
        raw: true,
      }) as unknown as Promise<{ paraUsuarioId: string; mes: string; total: string }[]>,
      MiembroHogar.findAll({ where: { hogarId }, attributes: ['usuarioId'], order: [['usuarioId', 'ASC']], raw: true }),
    ]);

    // Movimientos por (usuario, mes 'AAAA-MM').
    const movimientos = new Map<string, Movimiento>();
    const sumar = (usuarioId: string, mes: string, campo: keyof Movimiento, valor: unknown) => {
      const clave = `${usuarioId}|${mes}`;
      const m = movimientos.get(clave) ?? { pagado: 0, corresponde: 0, entregado: 0, recibido: 0 };
      m[campo] += n(valor);
      movimientos.set(clave, m);
    };
    for (const p of pagados) sumar(p.pagadoPorId, p.periodo.slice(0, 7), 'pagado', p.total);
    for (const c of correspondidos) sumar(c.usuarioId, String(c.periodo).slice(0, 7), 'corresponde', c.total);
    for (const e of entregados) sumar(e.deUsuarioId, e.mes, 'entregado', e.total);
    for (const r of recibidos) sumar(r.paraUsuarioId, r.mes, 'recibido', r.total);

    const mesDesde = desde.slice(0, 7);
    const mesHasta = hasta.slice(0, 7);
    const meses: string[] = [];
    for (let m = mesDesde; m <= mesHasta; m = sumarMeses(m, 1)) meses.push(m);

    // Acumulado inicial de cada miembro: todo lo anterior a `desde`.
    const acumulado = new Map<string, number>();
    for (const [clave, mov] of movimientos) {
      const [usuarioId, mes] = clave.split('|') as [string, string];
      if (mes < mesDesde) acumulado.set(usuarioId, (acumulado.get(usuarioId) ?? 0) + neto(mov));
    }

    const filas: SaldoMensualFila[] = [];
    for (const mes of meses) {
      for (const { usuarioId } of miembros) {
        const mov = movimientos.get(`${usuarioId}|${mes}`) ?? { pagado: 0, corresponde: 0, entregado: 0, recibido: 0 };
        const total = (acumulado.get(usuarioId) ?? 0) + neto(mov);
        acumulado.set(usuarioId, total);
        filas.push({
          periodo: mes,
          usuarioId,
          pagadoCop: mov.pagado,
          leCorrespondeCop: mov.corresponde,
          entregadoCop: mov.entregado,
          recibidoCop: mov.recibido,
          movimientoCop: neto(mov),
          acumuladoCop: total,
        });
      }
    }
    return filas;
  },
};
