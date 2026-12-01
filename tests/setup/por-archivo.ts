import { afterAll, beforeAll } from 'vitest';
import pg from 'pg';
import { configBasePruebas, TABLAS_SEMILLA } from './base-pruebas.js';
import { cerrarSql } from '../helpers/sql.js';

/**
 * Antes de cada archivo de pruebas: base limpia. TRUNCATE ... RESTART IDENTITY CASCADE de todas las tablas
 * de negocio, conservando roles, permisos y roles_permisos (sembrados por la migración).
 */
beforeAll(async () => {
  const cliente = new pg.Client(configBasePruebas());
  await cliente.connect();
  try {
    const { rows } = await cliente.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT (tablename = ANY($1))`,
      [TABLAS_SEMILLA],
    );
    if (rows.length > 0) {
      await cliente.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
    }
  } finally {
    await cliente.end();
  }
});

afterAll(async () => {
  await cerrarSql();
});
