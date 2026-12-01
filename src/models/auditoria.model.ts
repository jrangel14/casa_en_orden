import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase } from './comun.js';

/** Bitácora de acciones. id BIGINT identity (Postgres lo devuelve como string). */
export class Auditoria extends Model<InferAttributes<Auditoria>, InferCreationAttributes<Auditoria>> {
  declare id: CreationOptional<string>;
  declare hogarId: string | null;
  declare usuarioId: string | null;
  declare accion: string;
  declare entidad: string;
  declare entidadId: string | null;
  declare datos: Record<string, unknown> | null;
  declare ip: string | null;
  declare fecha: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

Auditoria.init(
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    hogarId: DataTypes.UUID,
    usuarioId: DataTypes.UUID,
    accion: { type: DataTypes.STRING(40), allowNull: false },
    entidad: { type: DataTypes.STRING(40), allowNull: false },
    entidadId: DataTypes.UUID,
    datos: DataTypes.JSONB,
    ip: DataTypes.INET,
    fecha: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, timestamps: false, tableName: 'auditoria', modelName: 'Auditoria' },
);
