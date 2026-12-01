import { col, fn, Op, where as sqlWhere } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { ESTADO } from '../constants/estado.js';
import { Categoria, ServicioRecurrente } from '../models/index.js';
import type { TipoCategoria } from '../models/categoria.model.js';

export type { TipoCategoria };

export type CategoriaDatos = { id: string; nombre: string; tipo: TipoCategoria; icono: string | null; estado: number };

const ATRIBUTOS = ['id', 'nombre', 'tipo', 'icono', 'estado'] as const;

/** Igualdad de nombre sin distinguir mayúsculas (el nombre ya llega sin espacios extremos). */
const mismoNombre = (nombre: string) => sqlWhere(fn('lower', col('nombre')), nombre.toLowerCase());

export const categoriasRepository = {
  /** Inserta varias categorías del hogar en una sola sentencia (categorías por defecto). */
  async crearVarias(hogarId: string, categorias: { nombre: string; tipo: TipoCategoria }[], { transaction }: OpcionesTx = {}) {
    await Categoria.bulkCreate(
      categorias.map((c) => ({ hogarId, ...c })),
      { transaction },
    );
  },

  /** Activas del hogar, por tipo (orden del enum: SERVICIO, MERCADO, OTRO) y nombre. */
  async listarActivas(hogarId: string, { transaction }: OpcionesTx = {}) {
    return (await Categoria.findAll({
      where: { hogarId },
      attributes: ['id', 'nombre', 'tipo', 'icono'],
      order: [
        ['tipo', 'ASC'],
        ['nombre', 'ASC'],
      ],
      raw: true,
      transaction,
    })) as Omit<CategoriaDatos, 'estado'>[];
  },

  async obtenerActiva(hogarId: string, categoriaId: string, { transaction }: OpcionesTx = {}) {
    const fila = await Categoria.findOne({ where: { hogarId, id: categoriaId }, attributes: [...ATRIBUTOS], raw: true, transaction });
    return (fila as CategoriaDatos | null) ?? undefined;
  },

  /**
   * Busca por nombre (sin distinguir mayúsculas) en TODAS las del hogar, activas e inactivas (scope
   * 'todos': hace falta para reactivar). Primero la activa; entre inactivas, la más reciente.
   */
  async buscarPorNombre(hogarId: string, nombre: string, { excluirId, transaction }: OpcionesTx & { excluirId?: string } = {}) {
    const fila = await Categoria.scope('todos').findOne({
      where: { hogarId, ...(excluirId && { id: { [Op.ne]: excluirId } }), [Op.and]: [mismoNombre(nombre)] },
      attributes: [...ATRIBUTOS],
      order: [
        ['estado', 'DESC'],
        ['fechaCreacion', 'DESC'],
      ],
      raw: true,
      transaction,
    });
    return (fila as CategoriaDatos | null) ?? undefined;
  },

  contarActivas(hogarId: string, { transaction }: OpcionesTx = {}) {
    return Categoria.count({ where: { hogarId }, transaction });
  },

  async crear(datos: { hogarId: string; nombre: string; tipo: TipoCategoria; icono: string | null }, { transaction }: OpcionesTx = {}) {
    const c = await Categoria.create(datos, { transaction });
    return { id: c.id, nombre: c.nombre, tipo: c.tipo, icono: c.icono ?? null };
  },

  /** Reactiva una categoría inactiva (scope 'todos'): estado 1 y los datos nuevos. */
  async reactivar(
    hogarId: string,
    categoriaId: string,
    datos: { nombre: string; tipo: TipoCategoria; icono: string | null },
    { transaction }: OpcionesTx = {},
  ) {
    await Categoria.scope('todos').update(
      { ...datos, estado: ESTADO.ACTIVO },
      { where: { hogarId, id: categoriaId, estado: ESTADO.INACTIVO }, transaction },
    );
  },

  async actualizar(
    hogarId: string,
    categoriaId: string,
    cambios: { nombre?: string; icono?: string | null },
    { transaction }: OpcionesTx = {},
  ) {
    await Categoria.update(cambios, { where: { hogarId, id: categoriaId }, transaction });
  },

  async inactivar(hogarId: string, categoriaId: string, { transaction }: OpcionesTx = {}) {
    const [n] = await Categoria.update({ estado: ESTADO.INACTIVO }, { where: { hogarId, id: categoriaId }, transaction });
    return n > 0;
  },

  /** Servicios recurrentes ACTIVOS que usan la categoría (impiden inactivarla). */
  async serviciosQueLaUsan(hogarId: string, categoriaId: string, { transaction }: OpcionesTx = {}) {
    return (await ServicioRecurrente.findAll({
      where: { hogarId, categoriaId },
      attributes: ['id', 'nombre'],
      order: [['nombre', 'ASC']],
      raw: true,
      transaction,
    })) as { id: string; nombre: string }[];
  },
};
