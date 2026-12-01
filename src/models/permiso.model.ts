import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase } from './comun.js';

/** Catálogo de permisos 'modulo.accion'. */
export class Permiso extends Model<InferAttributes<Permiso>, InferCreationAttributes<Permiso>> {
  declare id: number;
  declare codigo: string;
  declare modulo: string;
  declare descripcion: string;
  declare estado: CreationOptional<number>;
}

Permiso.init(
  {
    id: { type: DataTypes.SMALLINT, primaryKey: true },
    codigo: { type: DataTypes.STRING, allowNull: false },
    modulo: { type: DataTypes.STRING, allowNull: false },
    descripcion: { type: DataTypes.STRING, allowNull: false },
    estado: columnaEstado,
  },
  { ...opcionesBase, timestamps: false, tableName: 'permisos', modelName: 'Permiso' },
);
