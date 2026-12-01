import { DataTypes, Model, type InferAttributes, type NonAttribute } from 'sequelize';
import { sequelize } from '../db/sequelize.js';
import type { Perfil } from './perfil.model.js';

/**
 * VISTA de solo lectura `vw_saldos_miembros` (definida en las migraciones SQL): saldo acumulado de cada
 * miembro activo. saldo = pagado − le corresponde + entregado − recibido (> 0 le deben, < 0 debe).
 * Nunca se escribe ni se hace sync(). No tiene columna `estado`: la vista ya filtra estado = 1.
 * Los BIGINT llegan como texto: el repository los convierte a number.
 */
export class VwSaldoMiembro extends Model<InferAttributes<VwSaldoMiembro>> {
  declare hogarId: string;
  declare usuarioId: string;
  declare pagadoCop: string;
  declare leCorrespondeCop: string;
  declare entregadoCop: string;
  declare recibidoCop: string;
  declare saldoCop: string;

  declare perfil?: NonAttribute<Perfil>;
}

VwSaldoMiembro.init(
  {
    hogarId: { type: DataTypes.UUID, primaryKey: true },
    usuarioId: { type: DataTypes.UUID, primaryKey: true },
    pagadoCop: DataTypes.BIGINT,
    leCorrespondeCop: DataTypes.BIGINT,
    entregadoCop: DataTypes.BIGINT,
    recibidoCop: DataTypes.BIGINT,
    saldoCop: DataTypes.BIGINT,
  },
  { sequelize, tableName: 'vw_saldos_miembros', modelName: 'VwSaldoMiembro', timestamps: false },
);
