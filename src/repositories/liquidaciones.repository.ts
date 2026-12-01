import { Op, type WhereOptions } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { ESTADO } from '../constants/estado.js';
import { Liquidacion, Perfil } from '../models/index.js';

export type LiquidacionDetalle = {
  id: string;
  de: { usuarioId: string; nombres: string | null };
  para: { usuarioId: string; nombres: string | null };
  valorCop: number;
  fechaLiquidacion: string;
  nota: string | null;
  creadoPorId: string;
  fechaCreacion: Date;
};

export type FiltrosLiquidaciones = { desde?: string; hasta?: string; usuarioId?: string };

function whereFiltros(hogarId: string, f: FiltrosLiquidaciones): WhereOptions<Liquidacion> {
  const fecha = {
    ...(f.desde && { [Op.gte]: f.desde }),
    ...(f.hasta && { [Op.lte]: f.hasta }),
  };
  return {
    hogarId,
    ...((f.desde || f.hasta) && { fechaLiquidacion: fecha }),
    ...(f.usuarioId && { [Op.or]: [{ deUsuarioId: f.usuarioId }, { paraUsuarioId: f.usuarioId }] }),
  };
}

// Los perfiles se incluyen con scope 'todos': una liquidación histórica conserva los nombres.
const include = [
  { model: Perfil.scope('todos'), as: 'dePerfil', required: false, attributes: ['nombres'] },
  { model: Perfil.scope('todos'), as: 'paraPerfil', required: false, attributes: ['nombres'] },
];

function aDetalle(l: Liquidacion): LiquidacionDetalle {
  const p = l.get({ plain: true }) as unknown as Liquidacion & {
    dePerfil: { nombres: string } | null;
    paraPerfil: { nombres: string } | null;
  };
  return {
    id: p.id,
    de: { usuarioId: p.deUsuarioId, nombres: p.dePerfil?.nombres ?? null },
    para: { usuarioId: p.paraUsuarioId, nombres: p.paraPerfil?.nombres ?? null },
    valorCop: p.valorCop,
    fechaLiquidacion: p.fechaLiquidacion,
    nota: p.nota ?? null,
    creadoPorId: p.creadoPorId,
    fechaCreacion: p.fechaCreacion,
  };
}

export const liquidacionesRepository = {
  async crear(
    datos: {
      hogarId: string;
      deUsuarioId: string;
      paraUsuarioId: string;
      valorCop: number;
      fechaLiquidacion: string;
      nota: string | null;
      creadoPorId: string;
    },
    { transaction }: OpcionesTx = {},
  ) {
    const l = await Liquidacion.create(datos, { transaction });
    return { id: l.id };
  },

  async obtenerActiva(hogarId: string, liquidacionId: string, { transaction }: OpcionesTx = {}) {
    const l = await Liquidacion.findOne({ where: { hogarId, id: liquidacionId }, include, transaction });
    return l ? aDetalle(l) : undefined;
  },

  /** Página (orden: fecha_liquidacion desc, fecha_creacion desc) y total con los filtros. */
  async listar(hogarId: string, filtros: FiltrosLiquidaciones, pagina: number, limite: number) {
    const { rows, count } = await Liquidacion.findAndCountAll({
      where: whereFiltros(hogarId, filtros),
      include,
      order: [
        ['fechaLiquidacion', 'DESC'],
        ['fechaCreacion', 'DESC'],
        ['id', 'ASC'],
      ],
      limit: limite,
      offset: (pagina - 1) * limite,
      distinct: true,
    });
    return { items: rows.map(aDetalle), total: count };
  },

  async anular(hogarId: string, liquidacionId: string, { transaction }: OpcionesTx = {}) {
    const [afectadas] = await Liquidacion.update({ estado: ESTADO.INACTIVO }, { where: { hogarId, id: liquidacionId }, transaction });
    return afectadas > 0;
  },
};
