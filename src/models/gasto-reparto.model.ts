import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase } from './comun.js';

/** Parte de cada miembro en un gasto; la suma = gastos.valor_cop. */
export class GastoReparto extends Model<InferAttributes<GastoReparto>, InferCreationAttributes<GastoReparto>> {
  declare id: CreationOptional<string>;
  declare hogarId: string;
  declare gastoId: string;
  declare usuarioId: string;
  declare valorCop: number;
  declare estado: CreationOptional<number>;
}

GastoReparto.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    hogarId: { type: DataTypes.UUID, allowNull: false },
    gastoId: { type: DataTypes.UUID, allowNull: false },
    usuarioId: { type: DataTypes.UUID, allowNull: false },
    valorCop: { type: DataTypes.INTEGER, allowNull: false },
    estado: columnaEstado,
  },
  { ...opcionesBase, timestamps: false, tableName: 'gastos_reparto', modelName: 'GastoReparto' },
);
