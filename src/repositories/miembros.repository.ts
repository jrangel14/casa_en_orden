import { col, fn } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { ESTADO } from '../constants/estado.js';
import { Hogar, MiembroHogar, Perfil, Rol } from '../models/index.js';

const TOTAL_BPS = 10000;
const ROL_PROPIETARIO = 1;

/** Fila de membresía en cualquier estado: para decidir si se inserta, se reactiva o ya es miembro. */
export type Membresia = {
  id: string;
  rolId: number;
  estado: number;
  porcentajeBps: number;
};

export type MiembroDetalle = {
  usuarioId: string;
  nombres: string;
  apellidos: string | null;
  fotoUrl: string | null;
  rol: { id: number; codigo: string; nombre: string };
  porcentajeBps: number;
  fechaIngreso: Date;
};

const ATRIBUTOS_MEMBRESIA = ['id', 'rolId', 'estado', 'porcentajeBps'] as const;

/** Membresía activa de un usuario con lo necesario para decidir si puede eliminar su cuenta. */
export type MembresiaDeUsuario = Membresia & { hogarId: string; hogarNombre: string; miembrosActivos: number };

/** Historial de membresías (activas y retiradas) para exportar los datos del usuario. */
export type MembresiaHistorial = {
  hogar: { id: string; nombre: string; activo: boolean };
  rol: { codigo: string; nombre: string };
  porcentajeBps: number;
  fechaIngreso: Date;
  fechaRetiro: Date | null;
  activa: boolean;
};

export const miembrosRepository = {
  /**
   * Membresías ACTIVAS del usuario en hogares activos, con cuántos miembros activos tiene cada hogar
   * (él incluido). Ordenadas por hogar, para bloquear los hogares siempre en el mismo orden.
   */
  async activasDeUsuario(usuarioId: string, { transaction }: OpcionesTx = {}): Promise<MembresiaDeUsuario[]> {
    const filas = (await MiembroHogar.findAll({
      where: { usuarioId },
      attributes: [...ATRIBUTOS_MEMBRESIA, 'hogarId'],
      include: [{ model: Hogar, as: 'hogar', required: true, attributes: ['nombre'] }],
      order: [['hogarId', 'ASC']],
      raw: true,
      nest: true,
      transaction,
    })) as unknown as (Membresia & { hogarId: string; hogar: { nombre: string } })[];
    if (filas.length === 0) return [];
    const conteos = (await MiembroHogar.findAll({
      where: { hogarId: filas.map((f) => f.hogarId) },
      attributes: ['hogarId', [fn('count', col('id')), 'n']],
      group: ['hogar_id'],
      raw: true,
      transaction,
    })) as unknown as { hogarId: string; n: string }[];
    const porHogar = new Map(conteos.map((c) => [c.hogarId, Number(c.n)]));
    return filas.map(({ hogar, ...m }) => ({ ...m, hogarNombre: hogar.nombre, miembrosActivos: porHogar.get(m.hogarId) ?? 0 }));
  },

  /** Todas las membresías del usuario (también retiradas y de hogares inactivos), de la más reciente a la más antigua. */
  async historialDeUsuario(usuarioId: string): Promise<MembresiaHistorial[]> {
    const filas = (await MiembroHogar.scope('todos').findAll({
      where: { usuarioId },
      attributes: ['porcentajeBps', 'fechaIngreso', 'fechaRetiro', 'estado'],
      include: [
        { model: Hogar.scope('todos'), as: 'hogar', required: true, attributes: ['id', 'nombre', 'estado'] },
        { model: Rol.scope('todos'), as: 'rol', required: true, attributes: ['codigo', 'nombre'] },
      ],
      order: [['fechaIngreso', 'DESC']],
      raw: true,
      nest: true,
    })) as unknown as {
      porcentajeBps: number;
      fechaIngreso: Date;
      fechaRetiro: Date | null;
      estado: number;
      hogar: { id: string; nombre: string; estado: number };
      rol: { codigo: string; nombre: string };
    }[];
    return filas.map((f) => ({
      hogar: { id: f.hogar.id, nombre: f.hogar.nombre, activo: f.hogar.estado === ESTADO.ACTIVO },
      rol: f.rol,
      porcentajeBps: f.porcentajeBps,
      fechaIngreso: f.fechaIngreso,
      fechaRetiro: f.fechaRetiro,
      activa: f.estado === ESTADO.ACTIVO,
    }));
  },

  /** Incluye retirados (estado -1): scope 'todos'. */
  async buscar(hogarId: string, usuarioId: string, { transaction }: OpcionesTx = {}) {
    const fila = await MiembroHogar.scope('todos').findOne({
      where: { hogarId, usuarioId },
      attributes: [...ATRIBUTOS_MEMBRESIA],
      raw: true,
      transaction,
    });
    return (fila as Membresia | null) ?? undefined;
  },

  /** Solo miembros activos (defaultScope estado = 1). */
  async buscarVigente(hogarId: string, usuarioId: string, { transaction }: OpcionesTx = {}) {
    const fila = await MiembroHogar.findOne({
      where: { hogarId, usuarioId },
      attributes: [...ATRIBUTOS_MEMBRESIA],
      raw: true,
      transaction,
    });
    return (fila as Membresia | null) ?? undefined;
  },

  async agregar(
    datos: { hogarId: string; usuarioId: string; rolId: number; porcentajeBps: number },
    { transaction }: OpcionesTx = {},
  ) {
    await MiembroHogar.create(datos, { transaction });
  },

  /**
   * Reactiva una membresía retirada (el UNIQUE (hogar_id, usuario_id) impide insertar otra).
   * La fila se conserva porque gastos, repartos y liquidaciones históricos la referencian.
   */
  async reactivar(
    datos: { hogarId: string; usuarioId: string; rolId: number; porcentajeBps: number },
    { transaction }: OpcionesTx = {},
  ) {
    await MiembroHogar.scope('todos').update(
      {
        estado: ESTADO.ACTIVO,
        fechaRetiro: null,
        rolId: datos.rolId,
        porcentajeBps: datos.porcentajeBps,
        fechaIngreso: fn('now'),
      },
      { where: { hogarId: datos.hogarId, usuarioId: datos.usuarioId }, transaction },
    );
  },

  async listarVigentes(hogarId: string, { transaction }: OpcionesTx = {}): Promise<MiembroDetalle[]> {
    const filas = await MiembroHogar.findAll({
      where: { hogarId },
      attributes: ['usuarioId', 'porcentajeBps', 'fechaIngreso'],
      include: [
        { model: Perfil, as: 'perfil', required: true, attributes: ['nombres', 'apellidos', 'fotoUrl'] },
        { model: Rol, as: 'rol', required: true, attributes: ['id', 'codigo', 'nombre'] },
      ],
      order: [
        ['rolId', 'ASC'],
        ['fechaIngreso', 'ASC'],
      ],
      transaction,
    });
    return filas.map((m) => ({
      usuarioId: m.usuarioId,
      nombres: m.perfil!.nombres,
      apellidos: m.perfil!.apellidos,
      fotoUrl: m.perfil!.fotoUrl,
      rol: { id: m.rol!.id, codigo: m.rol!.codigo, nombre: m.rol!.nombre },
      porcentajeBps: m.porcentajeBps,
      fechaIngreso: m.fechaIngreso,
    }));
  },

  async actualizar(
    hogarId: string,
    usuarioId: string,
    cambios: { rolId?: number; porcentajeBps?: number },
    { transaction }: OpcionesTx = {},
  ) {
    await MiembroHogar.update(cambios, { where: { hogarId, usuarioId }, transaction });
  },

  /** Retira al miembro: estado -1 + fecha_retiro (la base ya no lo exige con CHECK: lo garantiza este método). */
  async retirar(hogarId: string, usuarioId: string, { transaction }: OpcionesTx = {}) {
    const [afectadas] = await MiembroHogar.update(
      { estado: ESTADO.INACTIVO, fechaRetiro: fn('now'), porcentajeBps: 0 },
      { where: { hogarId, usuarioId }, transaction },
    );
    return afectadas > 0;
  },

  /**
   * Modo IGUAL: reparte 10000 bps en partes iguales entre los miembros activos.
   * El residuo de la división entera va al PROPIETARIO (o, si no hubiera, al de ingreso más antiguo).
   * Debe llamarse con el hogar bloqueado (hogaresRepository.bloquear).
   */
  async recalcularPartesIguales(hogarId: string, { transaction }: OpcionesTx = {}) {
    const filas = await MiembroHogar.findAll({
      where: { hogarId },
      attributes: ['id', 'rolId', 'fechaIngreso'],
      order: [
        ['fechaIngreso', 'ASC'],
        ['id', 'ASC'],
      ],
      raw: true,
      transaction,
    });
    if (filas.length === 0) return;
    // El propietario primero (recibe el residuo); el resto, en orden de ingreso.
    const miembros = [...filas.filter((m) => m.rolId === ROL_PROPIETARIO), ...filas.filter((m) => m.rolId !== ROL_PROPIETARIO)];

    const base = Math.floor(TOTAL_BPS / miembros.length);
    const residuo = TOTAL_BPS - base * miembros.length;
    for (const [i, m] of miembros.entries()) {
      await MiembroHogar.update(
        { porcentajeBps: base + (i === 0 ? residuo : 0) },
        { where: { id: m.id }, transaction },
      );
    }
  },

  /**
   * Suma (o resta, si es negativo) bps al PROPIETARIO activo. Devuelve true si se aplicó; false si el
   * resultado quedaría fuera de 0–10000 (en ese caso no cambia nada).
   */
  async ajustarPropietario(hogarId: string, deltaBps: number, { transaction }: OpcionesTx = {}) {
    // Se llama con el hogar bloqueado (FOR UPDATE): leer y luego escribir no compite con otra petición.
    const propietario = await MiembroHogar.findOne({
      where: { hogarId, rolId: ROL_PROPIETARIO },
      attributes: ['id', 'porcentajeBps'],
      raw: true,
      transaction,
    });
    if (!propietario) return false;
    const nuevo = propietario.porcentajeBps + deltaBps;
    if (nuevo < 0 || nuevo > TOTAL_BPS) return false;
    await MiembroHogar.update({ porcentajeBps: nuevo }, { where: { id: propietario.id }, transaction });
    return true;
  },

  /** Hogares activos donde el usuario es PROPIETARIO activo (cupo MAX_HOGARES_PROPIOS). */
  contarHogaresPropios(usuarioId: string, { transaction }: OpcionesTx = {}) {
    return MiembroHogar.count({
      where: { usuarioId, rolId: ROL_PROPIETARIO },
      include: [{ model: Hogar, as: 'hogar', required: true, attributes: [] }],
      transaction,
    });
  },

  /** Membresías activas del usuario en hogares activos, con cualquier rol (cupo MAX_MEMBRESIAS_POR_USUARIO). */
  contarMembresias(usuarioId: string, { transaction }: OpcionesTx = {}) {
    return MiembroHogar.count({
      where: { usuarioId },
      include: [{ model: Hogar, as: 'hogar', required: true, attributes: [] }],
      transaction,
    });
  },

  /** Miembros activos con su porcentaje (para repartir un gasto). Orden estable por ingreso. */
  async listarParaReparto(hogarId: string, { transaction }: OpcionesTx = {}) {
    return (await MiembroHogar.findAll({
      where: { hogarId },
      attributes: ['usuarioId', 'porcentajeBps'],
      order: [
        ['fechaIngreso', 'ASC'],
        ['id', 'ASC'],
      ],
      raw: true,
      transaction,
    })) as { usuarioId: string; porcentajeBps: number }[];
  },

  async sumarPorcentajes(hogarId: string, { transaction }: OpcionesTx = {}) {
    return ((await MiembroHogar.sum('porcentajeBps', { where: { hogarId }, transaction })) as number | null) ?? 0;
  },
};
