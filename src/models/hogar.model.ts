import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, conAmbasFechas, opcionesBase } from './comun.js';

export type ModoReparto = 'IGUAL' | 'PERSONALIZADO';

export class Hogar extends Model<InferAttributes<Hogar>, InferCreationAttributes<Hogar>> {
  declare id: CreationOptional<string>;
  declare nombre: string;
  declare moneda: CreationOptional<string>;
  declare modoReparto: CreationOptional<ModoReparto>;
  declare creadoPorId: string;
  declare fechaCreacion: CreationOptional<Date>;
  declare fechaActualizacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

Hogar.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    nombre: { type: DataTypes.STRING(80), allowNull: false },
    moneda: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'COP' },
    modoReparto: { type: DataTypes.ENUM('IGUAL', 'PERSONALIZADO'), allowNull: false, defaultValue: 'IGUAL' },
    creadoPorId: { type: DataTypes.UUID, allowNull: false },
    fechaCreacion: DataTypes.DATE,
    fechaActualizacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...conAmbasFechas, tableName: 'hogares', modelName: 'Hogar' },
);
