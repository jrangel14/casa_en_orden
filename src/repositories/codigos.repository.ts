import { fn, Op, Transaction } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { ESTADO } from '../constants/estado.js';
import { TokenVerificacion } from '../models/index.js';
import type { TipoToken } from '../models/token-verificacion.model.js';

export type { TipoToken };

/** Código activo y sin usar del usuario, bloqueado para verificarlo. */
export type CodigoVigente = { id: string; tokenHash: string; intentos: number; vencido: boolean };

/** Códigos de un solo uso (tabla tokens_verificacion, D-52). Solo se guarda su hash. */
export const codigosRepository = {
  /** Fechas de emisión de ese tipo desde `desde` (incluye invalidados y usados), de la más reciente a la más antigua. */
  async emitidosDesde(usuarioId: string, tipo: TipoToken, desde: Date, { transaction }: OpcionesTx = {}) {
    const filas = await TokenVerificacion.scope('todos').findAll({
      where: { usuarioId, tipo, fechaCreacion: { [Op.gt]: desde } },
      attributes: ['fechaCreacion'],
      order: [['fechaCreacion', 'DESC']],
      raw: true,
      transaction,
    });
    return filas.map((f) => f.fechaCreacion);
  },

  /** Un código nuevo invalida los anteriores del mismo tipo que no se usaron (estado -1). */
  async invalidarActivos(usuarioId: string, tipo: TipoToken, { transaction }: OpcionesTx = {}) {
    await TokenVerificacion.update({ estado: ESTADO.INACTIVO }, { where: { usuarioId, tipo, usadoEn: null }, transaction });
  },

  async crear(
    datos: { id: string; usuarioId: string; tipo: TipoToken; tokenHash: string; expiraEn: Date },
    { transaction }: OpcionesTx = {},
  ) {
    await TokenVerificacion.create(datos, { transaction });
  },

  /**
   * El único código activo y sin usar de ese tipo (se busca por usuario + tipo, nunca por hash), bloqueado
   * con FOR UPDATE: dos intentos simultáneos no se pisan el contador ni usan el código dos veces.
   * `vencido` se mide con la hora de la base (D-21).
   */
  async bloquearVigente(usuarioId: string, tipo: TipoToken, transaction: Transaction): Promise<CodigoVigente | undefined> {
    const fila = (await TokenVerificacion.findOne({
      where: { usuarioId, tipo, usadoEn: null },
      attributes: ['id', 'tokenHash', 'intentos', 'expiraEn', [fn('now'), 'ahoraDb']],
      order: [['fechaCreacion', 'DESC']],
      lock: Transaction.LOCK.UPDATE,
      raw: true,
      transaction,
    })) as unknown as { id: string; tokenHash: string; intentos: number; expiraEn: Date; ahoraDb: Date } | null;
    if (!fila) return undefined;
    return { id: fila.id, tokenHash: fila.tokenHash, intentos: fila.intentos, vencido: fila.expiraEn <= fila.ahoraDb };
  },

  async registrarIntentoFallido(id: string, intentos: number, { transaction }: OpcionesTx = {}) {
    await TokenVerificacion.update({ intentos }, { where: { id }, transaction });
  },

  async marcarUsado(id: string, { transaction }: OpcionesTx = {}) {
    await TokenVerificacion.update({ usadoEn: fn('now') as unknown as Date }, { where: { id }, transaction });
  },
};
