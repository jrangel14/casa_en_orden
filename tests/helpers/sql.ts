import pg from 'pg';
import { configBasePruebas } from '../setup/base-pruebas.js';

/**
 * SQL directo SOLO para pruebas: preparar casos que la API no permite crear (p. ej. un bloqueo indefinido o
 * una sesión rotada hace un minuto) y verificar la base. La API (src/) nunca usa SQL a mano (D-44).
 */
let pool: pg.Pool | undefined;

export async function sql<T extends pg.QueryResultRow = Record<string, unknown>>(texto: string, params: unknown[] = []) {
  pool ??= new pg.Pool({ ...configBasePruebas(), max: 2 });
  return (await pool.query<T>(texto, params)).rows;
}

export async function cerrarSql() {
  await pool?.end();
  pool = undefined;
}
