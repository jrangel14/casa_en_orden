import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase } from './comun.js';

/** Catálogo fijo: 1 PROPIETARIO, 2 ADMINISTRADOR, 3 MIEMBRO, 4 LECTOR. */
export class Rol extends Model<InferAttributes<Rol>, InferCreationAttributes<Rol>> {
  declare id: number;
  declare codigo: string;
  declare nombre: string;
  declare descripcion: CreationOptional<string | null>;
  declare estado: CreationOptional<number>;
}

Rol.init(
  {
    id: { type: DataTypes.SMALLINT, primaryKey: true },
    codigo: { type: DataTypes.STRING, allowNull: false },
    nombre: { type: DataTypes.STRING, allowNull: false },
    descripcion: DataTypes.STRING,
    estado: columnaEstado,
  },
  { ...opcionesBase, timestamps: false, tableName: 'roles', modelName: 'Rol' },
);
