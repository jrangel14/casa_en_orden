import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type NonAttribute } from 'sequelize';
import { columnaEstado, opcionesBase, soloFechaCreacion } from './comun.js';
import type { Rol } from './rol.model.js';
import type { Perfil } from './perfil.model.js';

/** Código único de 8 caracteres; nunca rol PROPIETARIO (CHECK en la base). */
export class InvitacionHogar extends Model<InferAttributes<InvitacionHogar>, InferCreationAttributes<InvitacionHogar>> {
  declare id: CreationOptional<string>;
  declare hogarId: string;
  declare codigo: string;
  declare correo: string | null;
  declare rolId: CreationOptional<number>;
  declare invitadoPorId: string;
  declare aceptadaPorId: CreationOptional<string | null>;
  declare expiraEn: Date;
  declare aceptadaEn: CreationOptional<Date | null>;
  declare revocadaEn: CreationOptional<Date | null>;
  declare fechaCreacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;

  declare rol?: NonAttribute<Rol>;
  declare invitadoPorPerfil?: NonAttribute<Perfil>;
}

InvitacionHogar.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    hogarId: { type: DataTypes.UUID, allowNull: false },
    codigo: { type: DataTypes.STRING(12), allowNull: false },
    correo: DataTypes.STRING(255),
    rolId: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 3 },
    invitadoPorId: { type: DataTypes.UUID, allowNull: false },
    aceptadaPorId: DataTypes.UUID,
    expiraEn: { type: DataTypes.DATE, allowNull: false },
    aceptadaEn: DataTypes.DATE,
    revocadaEn: DataTypes.DATE,
    fechaCreacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...soloFechaCreacion, tableName: 'invitaciones_hogar', modelName: 'InvitacionHogar' },
);
