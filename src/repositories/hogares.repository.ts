import { Transaction } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { Hogar, MiembroHogar, Rol, VwPermisoMiembro } from '../models/index.js';
import type { ModoReparto } from '../models/hogar.model.js';
import { ESTADO } from '../constants/estado.js';

export type HogarDatos = {
  id: string;
  nombre: string;
  moneda: string;
  modoReparto: ModoReparto;
  creadoPorId: string;
  fechaCreacion: Date;
};

export type HogarDeUsuario = {
  id: string;
  nombre: string;
  moneda: string;
  modoReparto: ModoReparto;
  rol: { id: number; codigo: string; nombre: string };
  porcentajeBps: number;
  fechaIngreso: Date;
  /** Códigos 'modulo.accion' del rol del usuario en ese hogar (vw_permisos_miembro). */
  permisos: string[];
};

const ATRIBUTOS_HOGAR = ['id', 'nombre', 'moneda', 'modoReparto', 'creadoPorId', 'fechaCreacion'] as const;

export const hogaresRepository = {
  async crear(datos: { nombre: string; modoReparto: ModoReparto; creadoPorId: string }, { transaction }: OpcionesTx = {}) {
    const hogar = await Hogar.create(datos, { transaction });
    return { id: hogar.id };
  },

  async obtener(hogarId: string, { transaction }: OpcionesTx = {}) {
    const fila = await Hogar.findOne({ where: { id: hogarId }, attributes: [...ATRIBUTOS_HOGAR], raw: true, transaction });
    return (fila as HogarDatos | null) ?? undefined;
  },

  /**
   * Bloquea la fila del hogar hasta el fin de la transacción (SELECT ... FOR UPDATE). Toda operación que
   * cambie miembros o porcentajes lo llama primero: así esos cambios se aplican uno a la vez por hogar.
   */
  async bloquear(hogarId: string, transaction: Transaction) {
    const fila = await Hogar.findOne({
      where: { id: hogarId },
      attributes: [...ATRIBUTOS_HOGAR],
      lock: Transaction.LOCK.UPDATE,
      raw: true,
      transaction,
    });
    return (fila as HogarDatos | null) ?? undefined;
  },

  async actualizar(
    hogarId: string,
    cambios: { nombre?: string; modoReparto?: ModoReparto },
    { transaction }: OpcionesTx = {},
  ) {
    await Hogar.update(cambios, { where: { id: hogarId }, transaction });
  },

  /** Borrado lógico del hogar (estado -1): p. ej. cuando su único miembro elimina la cuenta. */
  async inactivar(hogarId: string, { transaction }: OpcionesTx = {}) {
    await Hogar.update({ estado: ESTADO.INACTIVO }, { where: { id: hogarId }, transaction });
  },

  /** Hogares donde el usuario es miembro activo, con su rol y sus permisos. */
  async listarDeUsuario(usuarioId: string, { transaction }: OpcionesTx = {}): Promise<HogarDeUsuario[]> {
    const filas = await MiembroHogar.findAll({
      where: { usuarioId },
      attributes: ['porcentajeBps', 'fechaIngreso'],
      // El defaultScope (estado = 1) de Hogar y Rol se aplica también en estos include.
      include: [
        { model: Hogar, as: 'hogar', required: true, attributes: ['id', 'nombre', 'moneda', 'modoReparto'] },
        { model: Rol, as: 'rol', required: true, attributes: ['id', 'codigo', 'nombre'] },
      ],
      order: [['fechaIngreso', 'ASC']],
      transaction,
    });
    if (filas.length === 0) return [];

    // Permisos de todos esos hogares en UNA consulta a la vista vw_permisos_miembro (modelo VwPermisoMiembro).
    const permisos = await VwPermisoMiembro.findAll({
      where: { usuarioId, hogarId: filas.map((m) => m.hogar!.id) },
      attributes: ['hogarId', 'permiso'],
      order: [['permiso', 'ASC']],
      raw: true,
      transaction,
    });
    const porHogar = new Map<string, string[]>();
    for (const p of permisos) porHogar.set(p.hogarId, [...(porHogar.get(p.hogarId) ?? []), p.permiso]);

    return filas.map((m) => {
      const { hogar, rol } = m;
      return {
        id: hogar!.id,
        nombre: hogar!.nombre,
        moneda: hogar!.moneda,
        modoReparto: hogar!.modoReparto,
        rol: { id: rol!.id, codigo: rol!.codigo, nombre: rol!.nombre },
        porcentajeBps: m.porcentajeBps,
        fechaIngreso: m.fechaIngreso,
        permisos: porHogar.get(hogar!.id) ?? [],
      };
    });
  },
};
