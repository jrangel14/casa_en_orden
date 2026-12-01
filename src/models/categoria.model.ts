import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase, soloFechaCreacion } from './comun.js';

export type TipoCategoria = 'SERVICIO' | 'MERCADO' | 'OTRO';

/** Nombre único por hogar. */
export class Categoria extends Model<InferAttributes<Categoria>, InferCreationAttributes<Categoria>> {
  declare id: CreationOptional<string>;
  declare hogarId: string;
  declare nombre: string;
  declare tipo: TipoCategoria;
  declare icono: CreationOptional<string | null>;
  declare fechaCreacion: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

Categoria.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    hogarId: { type: DataTypes.UUID, allowNull: false },
    nombre: { type: DataTypes.STRING(60), allowNull: false },
    tipo: { type: DataTypes.ENUM('SERVICIO', 'MERCADO', 'OTRO'), allowNull: false },
    icono: DataTypes.STRING(40),
    fechaCreacion: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, ...soloFechaCreacion, tableName: 'categorias', modelName: 'Categoria' },
);
