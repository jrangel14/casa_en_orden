import { DataTypes, Model, type InferAttributes } from 'sequelize';
import { sequelize } from '../db/sequelize.js';

/**
 * VISTA de solo lectura `vw_permisos_miembro`: un registro por permiso 'modulo.accion' de cada miembro
 * activo. Mismas condiciones que `fn_tiene_permiso` (miembro, rol, rol_permiso y permiso con estado = 1),
 * así que "tiene el permiso" = existe la fila. Nunca se escribe ni se hace sync().
 */
export class VwPermisoMiembro extends Model<InferAttributes<VwPermisoMiembro>> {
  declare hogarId: string;
  declare usuarioId: string;
  declare rol: string;
  declare permiso: string;
}

VwPermisoMiembro.init(
  {
    hogarId: { type: DataTypes.UUID, primaryKey: true },
    usuarioId: { type: DataTypes.UUID, primaryKey: true },
    rol: DataTypes.STRING,
    permiso: { type: DataTypes.STRING, primaryKey: true },
  },
  { sequelize, tableName: 'vw_permisos_miembro', modelName: 'VwPermisoMiembro', timestamps: false },
);
