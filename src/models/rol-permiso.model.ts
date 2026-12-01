import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase } from './comun.js';

/** Permisos por rol. PK compuesta (rol_id, permiso_id). */
export class RolPermiso extends Model<InferAttributes<RolPermiso>, InferCreationAttributes<RolPermiso>> {
  declare rolId: number;
  declare permisoId: number;
  declare estado: CreationOptional<number>;
}

RolPermiso.init(
  {
    rolId: { type: DataTypes.SMALLINT, primaryKey: true },
    permisoId: { type: DataTypes.SMALLINT, primaryKey: true },
    estado: columnaEstado,
  },
  { ...opcionesBase, timestamps: false, tableName: 'roles_permisos', modelName: 'RolPermiso' },
);
