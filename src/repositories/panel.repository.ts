import { Gasto } from '../models/index.js';

/** Consultas propias del panel. Lo demás se reutiliza de gastos, servicios y saldos. Solo gastos activos (defaultScope). */
export const panelRepository = {
  /** Total de los gastos activos de un periodo ('AAAA-MM-01', como se guarda en gastos.periodo). */
  async totalDelPeriodo(hogarId: string, periodo: string): Promise<number> {
    return Number((await Gasto.sum('valorCop', { where: { hogarId, periodo } })) ?? 0);
  },

  /** Ids de los gastos más recientes del periodo (fecha del gasto desc, luego fecha de creación desc). */
  async ultimosIds(hogarId: string, periodo: string, limite: number): Promise<string[]> {
    const filas = await Gasto.findAll({
      where: { hogarId, periodo },
      attributes: ['id'],
      order: [
        ['fechaGasto', 'DESC'],
        ['fechaCreacion', 'DESC'],
        ['id', 'ASC'],
      ],
      limit: limite,
      raw: true,
    });
    return filas.map((f) => f.id);
  },
};
