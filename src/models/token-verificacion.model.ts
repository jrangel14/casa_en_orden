import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase, soloFechaCreacion } from './comun.js';

export type TipoToken = 'VERIFICAR_CORREO' | 'RECUPERAR_CONTRASENA';

/** Tokens de un solo uso (hash con hashToken). */
export class TokenVerificacion extends Model<InferAttributes<TokenVerificacion>, InferCreationAttributes<TokenVerificacion>> {
  declare id: CreationOptional<string>;
  declare usuarioId: string;
  declare tipo: TipoToken;
  declare tokenHash: string;
  declare expiraEn: Date;
  declare usadoEn: CreationOptional<Date | null>;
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
    fechaCreacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...soloFechaCreacion, tableName: 'tokens_verificacion', modelName: 'TokenVerificacion' },
);
