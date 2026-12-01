import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, conAmbasFechas, opcionesBase } from './comun.js';

/** 1:1 con usuarios (la PK es usuario_id). */
export class Perfil extends Model<InferAttributes<Perfil>, InferCreationAttributes<Perfil>> {
  declare usuarioId: string;
  declare nombres: string;
  declare apellidos: CreationOptional<string | null>;
  declare telefono: CreationOptional<string | null>;
  declare fotoUrl: CreationOptional<string | null>;
  declare idioma: CreationOptional<string>;
  declare zonaHoraria: CreationOptional<string>;
  declare moneda: CreationOptional<string>;
  declare notificacionesPush: CreationOptional<boolean>;
  declare notificacionesCorreo: CreationOptional<boolean>;
  declare hogarPredeterminadoId: CreationOptional<string | null>;
  declare fechaCreacion: CreationOptional<Date>;
  declare fechaActualizacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

Perfil.init(
  {
    usuarioId: { type: DataTypes.UUID, primaryKey: true },
    nombres: { type: DataTypes.STRING(80), allowNull: false },
    apellidos: DataTypes.STRING(80),
    telefono: DataTypes.STRING(20),
    fotoUrl: DataTypes.TEXT,
    idioma: { type: DataTypes.STRING(5), allowNull: false, defaultValue: 'es' },
    zonaHoraria: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'America/Bogota' },
    moneda: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'COP' },
    notificacionesPush: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    notificacionesCorreo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    hogarPredeterminadoId: DataTypes.UUID,
    fechaCreacion: DataTypes.DATE,
    fechaActualizacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...conAmbasFechas, tableName: 'perfiles', modelName: 'Perfil' },
);
