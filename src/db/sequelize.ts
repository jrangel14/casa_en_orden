import { Sequelize, UniqueConstraintError, type Transaction } from 'sequelize';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

/** Reemplaza los literales de texto del SQL ('...', con '' escapadas) por '?'. */
export function ocultarValores(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/g, "'?'");
}

/**
 * Instancia única de Sequelize contra Supabase (Supavisor, modo transacción, puerto 6543).
 * El esquema lo manejan las migraciones SQL de supabase/migrations: NUNCA llamar a sync().
 */
export const sequelize = new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: 'postgres',
  dialectOptions: env.DB_HOST.includes('supabase') ? { ssl: { require: true, rejectUnauthorized: false } } : {},
  pool: { max: 10, min: 0, idle: 10_000, acquire: 30_000 },
  // SQL en los logs solo con LOG_SQL=true y nunca en producción, y SIN valores: los textos entre comillas
  // simples (correos, hashes, uuids) se reemplazan por '?'. Los parámetros $1, $2 no se registran.
  logging:
    env.LOG_SQL && env.NODE_ENV !== 'production'
      ? (sql: string) => logger.debug(`SQL ${ocultarValores(sql).replace(/^Executing \(default\): /, '')}`)
      : false,
  define: { underscored: true, freezeTableName: true },
});

/** Opciones que aceptan los repositories para participar en una transacción del service. */
export type OpcionesTx = { transaction?: Transaction };

/** true si el error es una violación de UNIQUE (23505), opcionalmente de una restricción concreta. */
export function esViolacionUnica(error: unknown, restriccion?: string): boolean {
  if (!(error instanceof UniqueConstraintError)) return false;
  if (!restriccion) return true;
  const original = error.parent as { constraint?: string } | undefined;
  return original?.constraint === restriccion;
}
