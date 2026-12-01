import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type NonAttribute } from 'sequelize';
import { columnaEstado, opcionesBase } from './comun.js';
import type { Hogar } from './hogar.model.js';
import type { Rol } from './rol.model.js';
import type { Perfil } from './perfil.model.js';

/**
 * Membresía usuario–hogar. UNIQUE (hogar_id, usuario_id) global: un retirado (estado -1 + fecha_retiro)
 * que vuelve se reactiva en la misma fila. Un solo PROPIETARIO activo por hogar (índice parcial).
 */
export class MiembroHogar extends Model<InferAttributes<MiembroHogar>, InferCreationAttributes<MiembroHogar>> {
  declare id: CreationOptional<string>;
  declare hogarId: string;
  declare usuarioId: string;
  declare rolId: number;
  declare porcentajeBps: number;
  declare fechaIngreso: CreationOptional<Date>;
  declare fechaRetiro: CreationOptional<Date | null>;
  declare estado: CreationOptional<number>;

  declare hogar?: NonAttribute<Hogar>;
  declare rol?: NonAttribute<Rol>;
  declare perfil?: NonAttribute<Perfil>;
}

MiembroHogar.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    hogarId: { type: DataTypes.UUID, allowNull: false },
    usuarioId: { type: DataTypes.UUID, allowNull: false },
    rolId: { type: DataTypes.SMALLINT, allowNull: false },
    porcentajeBps: { type: DataTypes.INTEGER, allowNull: false },
    fechaIngreso: DataTypes.DATE,
    fechaRetiro: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, timestamps: false, tableName: 'miembros_hogar', modelName: 'MiembroHogar' },
);
