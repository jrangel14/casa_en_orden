import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, conAmbasFechas, opcionesBase } from './comun.js';

/** Luz, agua…: día de vencimiento (1–31) y días de recordatorio (0–15). */
export class ServicioRecurrente extends Model<InferAttributes<ServicioRecurrente>, InferCreationAttributes<ServicioRecurrente>> {
  declare id: CreationOptional<string>;
  declare hogarId: string;
  declare categoriaId: string;
  declare nombre: string;
  declare proveedor: CreationOptional<string | null>;
  declare diaVencimiento: number;
  declare diasRecordatorio: CreationOptional<number>;
  declare fechaCreacion: CreationOptional<Date>;
  declare fechaActualizacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

ServicioRecurrente.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    hogarId: { type: DataTypes.UUID, allowNull: false },
    categoriaId: { type: DataTypes.UUID, allowNull: false },
    nombre: { type: DataTypes.STRING, allowNull: false },
    proveedor: DataTypes.STRING,
    diaVencimiento: { type: DataTypes.SMALLINT, allowNull: false },
    diasRecordatorio: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 3 },
    fechaCreacion: DataTypes.DATE,
    fechaActualizacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...conAmbasFechas, tableName: 'servicios_recurrentes', modelName: 'ServicioRecurrente' },
);
