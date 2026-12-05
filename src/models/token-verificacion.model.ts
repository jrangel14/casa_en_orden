import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase, soloFechaCreacion } from './comun.js';

export type TipoToken = 'VERIFICAR_CORREO' | 'RECUPERAR_CONTRASENA';

/**
 * Códigos de un solo uso (6 dígitos): solo se guarda HMAC("<id>:<código>") con hashToken (D-52).
 * Un código nuevo deja el anterior del mismo tipo en estado -1; con 5 intentos fallidos ya no se acepta.
 */
export class TokenVerificacion extends Model<InferAttributes<TokenVerificacion>, InferCreationAttributes<TokenVerificacion>> {
  declare id: CreationOptional<string>;
  declare usuarioId: string;
  declare tipo: TipoToken;
  declare tokenHash: string;
  declare expiraEn: Date;
  declare usadoEn: CreationOptional<Date | null>;
  /** Intentos fallidos con este código. */
  declare intentos: CreationOptional<number>;
  declare fechaCreacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

TokenVerificacion.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    usuarioId: { type: DataTypes.UUID, allowNull: false },
    tipo: { type: DataTypes.ENUM('VERIFICAR_CORREO', 'RECUPERAR_CONTRASENA'), allowNull: false },
    tokenHash: { type: DataTypes.TEXT, allowNull: false },
    expiraEn: { type: DataTypes.DATE, allowNull: false },
    usadoEn: DataTypes.DATE,
    intentos: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
    fechaCreacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...soloFechaCreacion, tableName: 'tokens_verificacion', modelName: 'TokenVerificacion' },
);
