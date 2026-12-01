import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type NonAttribute } from 'sequelize';
import { columnaEstado, opcionesBase, soloFechaCreacion } from './comun.js';
import type { Usuario } from './usuario.model.js';

/** Refresh tokens: solo se guarda su HMAC-SHA256 (token_hash). */
export class Sesion extends Model<InferAttributes<Sesion>, InferCreationAttributes<Sesion>> {
  declare id: CreationOptional<string>;
  declare usuarioId: string;
  declare tokenHash: string;
  declare dispositivo: string | null;
  declare ip: string | null;
  declare expiraEn: Date;
  declare revocadaEn: CreationOptional<Date | null>;
  /** No nulo = sesión rotada por un refresh. */
  declare reemplazadaPorId: CreationOptional<string | null>;
  declare fechaCreacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;

  declare usuario?: NonAttribute<Usuario>;
}

Sesion.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    usuarioId: { type: DataTypes.UUID, allowNull: false },
    tokenHash: { type: DataTypes.TEXT, allowNull: false },
    dispositivo: DataTypes.STRING(255),
    ip: DataTypes.INET,
    expiraEn: { type: DataTypes.DATE, allowNull: false },
    revocadaEn: DataTypes.DATE,
    reemplazadaPorId: DataTypes.UUID,
    fechaCreacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...soloFechaCreacion, tableName: 'sesiones', modelName: 'Sesion' },
);
