import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, conAmbasFechas, opcionesBase } from './comun.js';

export type OrigenGasto = 'MANUAL' | 'IMPORTACION';

/** valor_cop > 0 (pesos enteros); periodo = primer día del mes. */
export class Gasto extends Model<InferAttributes<Gasto>, InferCreationAttributes<Gasto>> {
  declare id: CreationOptional<string>;
  declare hogarId: string;
  declare categoriaId: string;
  declare servicioRecurrenteId: CreationOptional<string | null>;
  declare pagadoPorId: string;
  declare creadoPorId: string;
  declare valorCop: number;
  /** DATEONLY: 'AAAA-MM-DD'. */
  declare fechaGasto: string;
  declare periodo: string;
  declare comercio: CreationOptional<string | null>;
  declare nota: CreationOptional<string | null>;
  declare facturaUrl: CreationOptional<string | null>;
  declare origen: CreationOptional<OrigenGasto>;
  declare fechaCreacion: CreationOptional<Date>;
  declare fechaActualizacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

Gasto.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    hogarId: { type: DataTypes.UUID, allowNull: false },
    categoriaId: { type: DataTypes.UUID, allowNull: false },
    servicioRecurrenteId: DataTypes.UUID,
    pagadoPorId: { type: DataTypes.UUID, allowNull: false },
    creadoPorId: { type: DataTypes.UUID, allowNull: false },
    valorCop: { type: DataTypes.INTEGER, allowNull: false },
    fechaGasto: { type: DataTypes.DATEONLY, allowNull: false },
    periodo: { type: DataTypes.DATEONLY, allowNull: false },
    comercio: DataTypes.STRING,
    nota: DataTypes.STRING,
    facturaUrl: DataTypes.TEXT,
    origen: { type: DataTypes.ENUM('MANUAL', 'IMPORTACION'), allowNull: false, defaultValue: 'MANUAL' },
    fechaCreacion: DataTypes.DATE,
    fechaActualizacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...conAmbasFechas, tableName: 'gastos', modelName: 'Gasto' },
);
