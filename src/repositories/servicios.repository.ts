import { col, fn, Op, where as sqlWhere } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { ESTADO } from '../constants/estado.js';
import { Categoria, ServicioRecurrente } from '../models/index.js';
import type { TipoCategoria } from '../models/categoria.model.js';

export type ServicioDatos = {
  id: string;
  nombre: string;
  proveedor: string | null;
  diaVencimiento: number;
  diasRecordatorio: number;
  categoria: { id: string; nombre: string; tipo: TipoCategoria; icono: string | null } | null;
};

type CamposServicio = {
  categoriaId: string;
  nombre: string;
  proveedor: string | null;
  diaVencimiento: number;
  diasRecordatorio: number;
};

const include = [{ model: Categoria, as: 'categoria', required: false, attributes: ['id', 'nombre', 'tipo', 'icono'] }];

function aPlano(s: ServicioRecurrente): ServicioDatos {
  const c = (s as unknown as { categoria?: Categoria | null }).categoria;
  return {
    id: s.id,
    nombre: s.nombre,
    proveedor: s.proveedor ?? null,
    diaVencimiento: s.diaVencimiento,
    diasRecordatorio: s.diasRecordatorio,
    categoria: c ? { id: c.id, nombre: c.nombre, tipo: c.tipo, icono: c.icono ?? null } : null,
  };
}

export const serviciosRepository = {
  async listarActivos(hogarId: string, { transaction }: OpcionesTx = {}) {
    const filas = await ServicioRecurrente.findAll({
      where: { hogarId },
      attributes: ['id', 'nombre', 'proveedor', 'diaVencimiento', 'diasRecordatorio'],
      include,
      order: [['nombre', 'ASC']],
      transaction,
    });
    return filas.map(aPlano);
  },

  async obtenerActivo(hogarId: string, servicioId: string, { transaction }: OpcionesTx = {}) {
    const s = await ServicioRecurrente.findOne({
      where: { hogarId, id: servicioId },
      attributes: ['id', 'nombre', 'proveedor', 'diaVencimiento', 'diasRecordatorio'],
      include,
      transaction,
    });
    return s ? aPlano(s) : undefined;
  },

  /** ¿Hay otro servicio ACTIVO del hogar con ese nombre (sin distinguir mayúsculas)? */
  async existeNombreActivo(hogarId: string, nombre: string, { excluirId, transaction }: OpcionesTx & { excluirId?: string } = {}) {
    const n = await ServicioRecurrente.count({
      where: {
        hogarId,
        ...(excluirId && { id: { [Op.ne]: excluirId } }),
        [Op.and]: [sqlWhere(fn('lower', col('nombre')), nombre.toLowerCase())],
      },
      transaction,
    });
    return n > 0;
  },

  contarActivos(hogarId: string, { transaction }: OpcionesTx = {}) {
    return ServicioRecurrente.count({ where: { hogarId }, transaction });
  },

  async crear(hogarId: string, datos: CamposServicio, { transaction }: OpcionesTx = {}) {
    const s = await ServicioRecurrente.create({ hogarId, ...datos }, { transaction });
    return { id: s.id };
  },

  async actualizar(hogarId: string, servicioId: string, cambios: Partial<CamposServicio>, { transaction }: OpcionesTx = {}) {
    await ServicioRecurrente.update(cambios, { where: { hogarId, id: servicioId }, transaction });
  },

  async inactivar(hogarId: string, servicioId: string, { transaction }: OpcionesTx = {}) {
    const [n] = await ServicioRecurrente.update({ estado: ESTADO.INACTIVO }, { where: { hogarId, id: servicioId }, transaction });
    return n > 0;
  },
};
