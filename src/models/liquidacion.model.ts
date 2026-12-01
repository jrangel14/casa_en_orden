import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase, soloFechaCreacion } from './comun.js';

/** Pago entre miembros: de_usuario_id → para_usuario_id (distintos), valor_cop > 0. */
export class Liquidacion extends Model<InferAttributes<Liquidacion>, InferCreationAttributes<Liquidacion>> {
  declare id: CreationOptional<string>;
  declare hogarId: string;
  declare deUsuarioId: string;
  declare paraUsuarioId: string;
  declare valorCop: number;
  /** DATEONLY: 'AAAA-MM-DD'. */
  declare fechaLiquidacion: string;
  declare nota: CreationOptional<string | null>;
  declare creadoPorId: string;
  declare fechaCreacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

Liquidacion.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    hogarId: { type: DataTypes.UUID, allowNull: false },
    deUsuarioId: { type: DataTypes.UUID, allowNull: false },
    paraUsuarioId: { type: DataTypes.UUID, allowNull: false },
    valorCop: { type: DataTypes.INTEGER, allowNull: false },
    fechaLiquidacion: { type: DataTypes.DATEONLY, allowNull: false },
    nota: DataTypes.STRING,
    creadoPorId: { type: DataTypes.UUID, allowNull: false },
    fechaCreacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...soloFechaCreacion, tableName: 'liquidaciones', modelName: 'Liquidacion' },
);
