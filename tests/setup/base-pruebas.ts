import pg from 'pg';

/**
 * Conexión a la base de PRUEBAS (PostgreSQL temporal: Docker en local, servicio en CI).
 * Protección: las pruebas borran y recrean el esquema `public`, así que NUNCA corren contra Supabase ni
 * contra una base cuyo nombre no sea de pruebas.
 */
export function configBasePruebas(): pg.ClientConfig {
  const host = process.env.DB_HOST ?? '';
  const database = process.env.DB_NAME ?? '';
  if (!host) {
    throw new Error('Faltan las variables DB_* de la base de pruebas. En local: copia .env.test.example a .env.test.');
  }
  if (host.toLowerCase().includes('supabase')) {
    throw new Error(
      `PRUEBAS ABORTADAS: DB_HOST apunta a Supabase (${host}). Las pruebas borran la base y solo corren contra un ` +
        'PostgreSQL temporal (docker compose -f docker-compose.test.yml up -d). Supabase es solo para datos reales.',
    );
  }
  if (!/test|prueba/i.test(database)) {
    throw new Error(`PRUEBAS ABORTADAS: DB_NAME="${database}" no parece una base de pruebas (debe contener "test" o "prueba").`);
  }
  return {
    host,
    port: Number(process.env.DB_PORT ?? 5432),
    database,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  };
}

/** Tablas que NO se limpian entre archivos: los catálogos sembrados por la migración. */
export const TABLAS_SEMILLA = ['roles', 'permisos', 'roles_permisos'];
