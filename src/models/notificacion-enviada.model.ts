import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from 'sequelize';
import { columnaEstado, opcionesBase } from './comun.js';

export type TipoNotificacion = 'VENCIMIENTO_SERVICIO' | 'GASTO_REGISTRADO' | 'LIQUIDACION_REGISTRADA' | 'INVITACION';

/** Evita repetir recordatorios (único por servicio, usuario y periodo). */
export class NotificacionEnviada extends Model<InferAttributes<NotificacionEnviada>, InferCreationAttributes<NotificacionEnviada>> {
  declare id: CreationOptional<string>;
  declare hogarId: string;
  declare usuarioId: string;
  declare servicioRecurrenteId: CreationOptional<string | null>;
  declare tipo: TipoNotificacion;
  declare periodo: CreationOptional<string | null>;
  declare fechaEnvio: CreationOptional<Date>;
  declare estado: CreationOptional<number>;
}

NotificacionEnviada.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    hogarId: { type: DataTypes.UUID, allowNull: false },
    usuarioId: { type: DataTypes.UUID, allowNull: false },
    servicioRecurrenteId: DataTypes.UUID,
    tipo: {
      type: DataTypes.ENUM('VENCIMIENTO_SERVICIO', 'GASTO_REGISTRADO', 'LIQUIDACION_REGISTRADA', 'INVITACION'),
      allowNull: false,
    },
    periodo: DataTypes.DATEONLY,
    fechaEnvio: DataTypes.DATE,
    estado: columnaEstado,
  },
  { ...opcionesBase, timestamps: false, tableName: 'notificaciones_enviadas', modelName: 'NotificacionEnviada' },
);
