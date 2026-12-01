import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { configBasePruebas } from './base-pruebas.js';

/**
 * Una vez antes de todas las pruebas de integración: deja la base de pruebas vacía y aplica, en orden, las
 * migraciones de supabase/migrations (las mismas que tiene Supabase). Así se prueba el esquema real.
 */
export default async function () {
  const cliente = new pg.Client(configBasePruebas());
  await cliente.connect();
  try {
    await cliente.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    const carpeta = join(process.cwd(), 'supabase', 'migrations');
    const migraciones = readdirSync(carpeta)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const archivo of migraciones) {
      await cliente.query(readFileSync(join(carpeta, archivo), 'utf8'));
    }
  } finally {
    await cliente.end();
  }
}
