import { DataTypes } from 'sequelize';
import { sequelize } from '../db/sequelize.js';
import { ESTADO } from '../constants/estado.js';

/**
 * Opciones comunes de todos los modelos:
 * - defaultScope: solo filas con estado = 1 (activo). También aplica en update() y en los include.
 * - scope 'todos': sin filtro de estado (p. ej. para reactivar un miembro retirado).
 */
export const opcionesBase = {
  sequelize,
  defaultScope: { where: { estado: ESTADO.ACTIVO } },
  scopes: { todos: {} },
} as const;

/** Columna estado: SMALLINT, 1 = activo, -1 = inactivo (CHECK en la base). */
export const columnaEstado = {
  type: DataTypes.SMALLINT,
  allowNull: false,
  defaultValue: ESTADO.ACTIVO,
} as const;

/** Tablas con fecha_creacion y fecha_actualizacion (esta última también la mantiene un trigger). */
export const conAmbasFechas = { timestamps: true, createdAt: 'fechaCreacion', updatedAt: 'fechaActualizacion' } as const;
/** Tablas con solo fecha_creacion. */
export const soloFechaCreacion = { timestamps: true, createdAt: 'fechaCreacion', updatedAt: false } as const;
