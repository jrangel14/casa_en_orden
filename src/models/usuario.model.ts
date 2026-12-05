import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type NonAttribute } from 'sequelize';
import { columnaEstado, conAmbasFechas, opcionesBase } from './comun.js';
import type { Perfil } from './perfil.model.js';

export class Usuario extends Model<InferAttributes<Usuario>, InferCreationAttributes<Usuario>> {
  declare id: CreationOptional<string>;
  declare correo: string;
  /** NULL solo en cuentas eliminadas (estado -1; CHECK en la base). */
  declare contrasenaHash: string | null;
  declare correoVerificadoEn: CreationOptional<Date | null>;
  declare esSuperadmin: CreationOptional<boolean>;
  declare intentosFallidos: CreationOptional<number>;
  /** > now() = bloqueado; 'infinity' = bloqueo indefinido. */
  declare bloqueadoHasta: CreationOptional<Date | null>;
  declare ultimoAcceso: CreationOptional<Date | null>;
  /** Política de tratamiento de datos aceptada (Ley 1581): versión y fecha, o ambas NULL. */
  declare politicaDatosVersion: CreationOptional<string | null>;
  declare politicaDatosAceptadaEn: CreationOptional<Date | null>;
  declare fechaCreacion: CreationOptional<Date>;
  declare fechaActualizacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;

  declare perfil?: NonAttribute<Perfil>;
}

Usuario.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    correo: { type: DataTypes.STRING(255), allowNull: false },
    contrasenaHash: { type: DataTypes.TEXT, allowNull: true },
    correoVerificadoEn: DataTypes.DATE,
    esSuperadmin: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    intentosFallidos: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
    bloqueadoHasta: DataTypes.DATE,
    ultimoAcceso: DataTypes.DATE,
    politicaDatosVersion: DataTypes.STRING(20),
    politicaDatosAceptadaEn: DataTypes.DATE,
    fechaCreacion: DataTypes.DATE,
    fechaActualizacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...conAmbasFechas, tableName: 'usuarios', modelName: 'Usuario' },
);
