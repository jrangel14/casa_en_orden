import { col, fn, Op, type WhereOptions } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { ESTADO } from '../constants/estado.js';
import { Categoria, Gasto, GastoReparto, Perfil, ServicioRecurrente } from '../models/index.js';
import type { TipoCategoria } from '../models/categoria.model.js';
import type { Parte } from '../utils/reparto.js';

export type PagoDeServicio = {
  servicioRecurrenteId: string;
  valorCop: number;
  pagadoPor: { usuarioId: string; nombres: string | null };
  fechaGasto: string;
};

/** Campos propios del gasto (sin relaciones), tal como se guardan. `periodo` = 'AAAA-MM-01'. */
export type GastoBase = {
  id: string;
  categoriaId: string;
  servicioRecurrenteId: string | null;
  pagadoPorId: string;
  creadoPorId: string;
  valorCop: number;
  fechaGasto: string;
  periodo: string;
  comercio: string | null;
  nota: string | null;
};

export type GastoDetalle = {
  id: string;
  valorCop: number;
  fechaGasto: string;
  /** 'AAAA-MM' */
  periodo: string;
  comercio: string | null;
  nota: string | null;
  origen: string;
  categoria: { id: string; nombre: string; tipo: TipoCategoria } | null;
  servicio: { id: string; nombre: string } | null;
  pagadoPor: { usuarioId: string; nombres: string | null };
  creadoPorId: string;
  reparto: { usuarioId: string; nombres: string | null; valorCop: number }[];
  fechaCreacion: Date;
};

export type FiltrosGastos = {
  periodo: string; // 'AAAA-MM-01'
  categoriaId?: string;
  tipo?: TipoCategoria;
  pagadoPorId?: string;
  servicioRecurrenteId?: string;
};

const ATRIBUTOS_BASE = [
  'id',
  'categoriaId',
  'servicioRecurrenteId',
  'pagadoPorId',
  'creadoPorId',
  'valorCop',
  'fechaGasto',
  'periodo',
  'comercio',
  'nota',
] as const;

function whereFiltros(hogarId: string, f: FiltrosGastos): WhereOptions<Gasto> {
  return {
    hogarId,
    periodo: f.periodo,
    ...(f.categoriaId && { categoriaId: f.categoriaId }),
    ...(f.pagadoPorId && { pagadoPorId: f.pagadoPorId }),
    ...(f.servicioRecurrenteId && { servicioRecurrenteId: f.servicioRecurrenteId }),
  };
}

/** Filtro por tipo: join con la categoría (también las inactivas: un gasto histórico conserva su categoría). */
const includeTipo = (tipo?: TipoCategoria) =>
  tipo ? [{ model: Categoria.scope('todos'), as: 'categoria', required: true, attributes: [], where: { tipo } }] : [];

export const gastosRepository = {
  async crear(
    datos: Omit<GastoBase, 'id'> & { hogarId: string },
    { transaction }: OpcionesTx = {},
  ) {
    const g = await Gasto.create({ ...datos, origen: 'MANUAL' }, { transaction });
    return { id: g.id };
  },

  async crearReparto(hogarId: string, gastoId: string, partes: Parte[], { transaction }: OpcionesTx = {}) {
    await GastoReparto.bulkCreate(
      partes.map((p) => ({ hogarId, gastoId, usuarioId: p.usuarioId, valorCop: p.valorCop })),
      { transaction },
    );
  },

  async obtenerActivo(hogarId: string, gastoId: string, { transaction }: OpcionesTx = {}) {
    const fila = await Gasto.findOne({ where: { hogarId, id: gastoId }, attributes: [...ATRIBUTOS_BASE], raw: true, transaction });
    return (fila as GastoBase | null) ?? undefined;
  },

  /** ¿Hay otro gasto ACTIVO de ese servicio en ese periodo? */
  async existeGastoDeServicio(
    hogarId: string,
    servicioRecurrenteId: string,
    periodo: string,
    { excluirId, transaction }: OpcionesTx & { excluirId?: string } = {},
  ) {
    const n = await Gasto.count({
      where: { hogarId, servicioRecurrenteId, periodo, ...(excluirId && { id: { [Op.ne]: excluirId } }) },
      transaction,
    });
    return n > 0;
  },

  /** Reparto activo del gasto. */
  async repartoActual(gastoId: string, { transaction }: OpcionesTx = {}) {
    return (await GastoReparto.findAll({
      where: { gastoId },
      attributes: ['usuarioId', 'valorCop'],
      order: [['valorCop', 'DESC']],
      raw: true,
      transaction,
    })) as Parte[];
  },

  /**
   * Deja el reparto del gasto igual a `partes`. El UNIQUE (gasto_id, usuario_id) incluye filas inactivas:
   * si el usuario ya tiene fila se ACTUALIZA (valor y estado 1); si no, se inserta; a quien ya no
   * participa se le pone estado -1. Nunca se borra.
   */
  async sincronizarReparto(hogarId: string, gastoId: string, partes: Parte[], { transaction }: OpcionesTx = {}) {
    const existentes = (await GastoReparto.scope('todos').findAll({
      where: { gastoId },
      attributes: ['id', 'usuarioId'],
      raw: true,
      transaction,
    })) as { id: string; usuarioId: string }[];
    const porUsuario = new Map(existentes.map((e) => [e.usuarioId, e.id]));
    const nuevos = new Set(partes.map((p) => p.usuarioId));

    for (const p of partes) {
      const id = porUsuario.get(p.usuarioId);
      if (id) {
        await GastoReparto.scope('todos').update({ valorCop: p.valorCop, estado: ESTADO.ACTIVO }, { where: { id }, transaction });
      } else {
        await GastoReparto.create({ hogarId, gastoId, usuarioId: p.usuarioId, valorCop: p.valorCop }, { transaction });
      }
    }
    const salen = existentes.filter((e) => !nuevos.has(e.usuarioId)).map((e) => e.id);
    if (salen.length > 0) {
      await GastoReparto.scope('todos').update({ estado: ESTADO.INACTIVO }, { where: { id: salen }, transaction });
    }
  },

  async actualizar(hogarId: string, gastoId: string, cambios: Partial<Omit<GastoBase, 'id'>>, { transaction }: OpcionesTx = {}) {
    await Gasto.update(cambios, { where: { hogarId, id: gastoId }, transaction });
  },

  /** Borrado lógico del gasto y de su reparto. */
  async inactivar(hogarId: string, gastoId: string, { transaction }: OpcionesTx = {}) {
    await Gasto.update({ estado: ESTADO.INACTIVO }, { where: { hogarId, id: gastoId }, transaction });
    await GastoReparto.update({ estado: ESTADO.INACTIVO }, { where: { hogarId, gastoId }, transaction });
  },

  /** Página de ids (orden: fecha_gasto desc, fecha_creacion desc) y total con los filtros. */
  async listarIds(hogarId: string, filtros: FiltrosGastos, pagina: number, limite: number) {
    const { rows, count } = await Gasto.findAndCountAll({
      where: whereFiltros(hogarId, filtros),
      attributes: ['id'],
      include: includeTipo(filtros.tipo),
      order: [
        ['fechaGasto', 'DESC'],
        ['fechaCreacion', 'DESC'],
        ['id', 'ASC'],
      ],
      limit: limite,
      offset: (pagina - 1) * limite,
      distinct: true,
    });
    return { ids: rows.map((r) => r.id), total: count };
  },

  /** Suma por categoría con los mismos filtros (sin paginar). */
  async totalesPorCategoria(hogarId: string, filtros: FiltrosGastos) {
    const sumas = (await Gasto.findAll({
      where: whereFiltros(hogarId, filtros),
      attributes: ['categoriaId', [fn('sum', col('Gasto.valor_cop')), 'totalCop']],
      include: includeTipo(filtros.tipo),
      group: ['Gasto.categoria_id'],
      raw: true,
    })) as unknown as { categoriaId: string; totalCop: string }[];
    if (sumas.length === 0) return [];
    const categorias = (await Categoria.scope('todos').findAll({
      where: { id: sumas.map((s) => s.categoriaId) },
      attributes: ['id', 'nombre', 'tipo'],
      raw: true,
    })) as { id: string; nombre: string; tipo: TipoCategoria }[];
    const porId = new Map(categorias.map((c) => [c.id, c]));
    return sumas
      .map((s) => ({
        categoriaId: s.categoriaId,
        nombre: porId.get(s.categoriaId)?.nombre ?? null,
        tipo: porId.get(s.categoriaId)?.tipo ?? null,
        totalCop: Number(s.totalCop),
      }))
      .sort((a, b) => b.totalCop - a.totalCop);
  },

  /**
   * Gastos ACTIVOS con categoría y servicio (aunque hoy estén inactivos), quién pagó y reparto activo con
   * nombres. Respeta el orden de `ids`.
   */
  async obtenerDetalles(hogarId: string, ids: string[], { transaction }: OpcionesTx = {}): Promise<GastoDetalle[]> {
    if (ids.length === 0) return [];
    const filas = await Gasto.findAll({
      where: { hogarId, id: ids },
      include: [
        { model: Categoria.scope('todos'), as: 'categoria', required: false, attributes: ['id', 'nombre', 'tipo'] },
        { model: ServicioRecurrente.scope('todos'), as: 'servicioRecurrente', required: false, attributes: ['id', 'nombre'] },
        { model: Perfil.scope('todos'), as: 'pagadoPorPerfil', required: false, attributes: ['nombres'] },
        {
          model: GastoReparto,
          as: 'reparto',
          required: false,
          attributes: ['usuarioId', 'valorCop'],
          include: [{ model: Perfil.scope('todos'), as: 'perfil', required: false, attributes: ['nombres'] }],
        },
      ],
      transaction,
    });
    const porId = new Map(
      filas.map((g) => {
        const p = g.get({ plain: true }) as unknown as Gasto & {
          categoria: { id: string; nombre: string; tipo: TipoCategoria } | null;
          servicioRecurrente: { id: string; nombre: string } | null;
          pagadoPorPerfil: { nombres: string } | null;
          reparto: { usuarioId: string; valorCop: number; perfil: { nombres: string } | null }[];
        };
        const detalle: GastoDetalle = {
          id: p.id,
          valorCop: p.valorCop,
          fechaGasto: p.fechaGasto,
          periodo: p.periodo.slice(0, 7),
          comercio: p.comercio ?? null,
          nota: p.nota ?? null,
          origen: p.origen,
          categoria: p.categoria ? { id: p.categoria.id, nombre: p.categoria.nombre, tipo: p.categoria.tipo } : null,
          servicio: p.servicioRecurrente ? { id: p.servicioRecurrente.id, nombre: p.servicioRecurrente.nombre } : null,
          pagadoPor: { usuarioId: p.pagadoPorId, nombres: p.pagadoPorPerfil?.nombres ?? null },
          creadoPorId: p.creadoPorId,
          reparto: (p.reparto ?? [])
            .map((r) => ({ usuarioId: r.usuarioId, nombres: r.perfil?.nombres ?? null, valorCop: r.valorCop }))
            .sort((a, b) => b.valorCop - a.valorCop),
          fechaCreacion: p.fechaCreacion,
        };
        return [p.id, detalle];
      }),
    );
    return ids.map((id) => porId.get(id)).filter((d): d is GastoDetalle => Boolean(d));
  },

  /**
   * Gastos ACTIVOS del periodo (primer día del mes, como se guarda en gastos.periodo) asociados a esos
   * servicios recurrentes, del más reciente al más antiguo. (Lo usa servicios recurrentes.)
   */
  async pagosDeServicios(hogarId: string, servicioIds: string[], periodo: string, { transaction }: OpcionesTx = {}) {
    if (servicioIds.length === 0) return [];
    const filas = await Gasto.findAll({
      where: { hogarId, servicioRecurrenteId: servicioIds, periodo },
      attributes: ['servicioRecurrenteId', 'valorCop', 'pagadoPorId', 'fechaGasto'],
      include: [{ model: Perfil, as: 'pagadoPorPerfil', required: false, attributes: ['nombres'] }],
      order: [
        ['fechaGasto', 'DESC'],
        ['fechaCreacion', 'DESC'],
      ],
      transaction,
    });
    return filas.map((g): PagoDeServicio => {
      const perfil = (g as unknown as { pagadoPorPerfil?: Perfil | null }).pagadoPorPerfil;
      return {
        servicioRecurrenteId: g.servicioRecurrenteId!,
        valorCop: g.valorCop,
        pagadoPor: { usuarioId: g.pagadoPorId, nombres: perfil?.nombres ?? null },
        fechaGasto: g.fechaGasto,
      };
    });
  },
};
