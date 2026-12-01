import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase, soloFechaCreacion } from './comun.js';

export type PlataformaMovil = 'IOS' | 'ANDROID';

/** Token de Expo Push por usuario y plataforma. */
export class DispositivoPush extends Model<InferAttributes<DispositivoPush>, InferCreationAttributes<DispositivoPush>> {
  declare id: CreationOptional<string>;
  declare usuarioId: string;
  declare tokenExpo: string;
  declare plataforma: PlataformaMovil;
  declare ultimoUso: CreationOptional<Date>;
  declare fechaCreacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

DispositivoPush.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    usuarioId: { type: DataTypes.UUID, allowNull: false },
    tokenExpo: { type: DataTypes.TEXT, allowNull: false },
    plataforma: { type: DataTypes.ENUM('IOS', 'ANDROID'), allowNull: false },
    ultimoUso: DataTypes.DATE,
    fechaCreacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...soloFechaCreacion, tableName: 'dispositivos_push', modelName: 'DispositivoPush' },
);
