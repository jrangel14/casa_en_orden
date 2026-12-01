import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Variables de la base de pruebas: en local salen de .env.test (no se versiona); en CI, del workflow.
// loadEnvFile no pisa variables que ya existan en el entorno.
if (existsSync('.env.test')) process.loadEnvFile('.env.test');

// Ajustes comunes de las pruebas de integración (cada suite puede sobrescribirlos con crearContexto()).
const entornoPruebas = {
  NODE_ENV: 'test',
  AUTH_RATE_LIMIT_MAX: '100000', // alto: solo la prueba del 429 lo baja a 10
  TRUST_PROXY: '0',
  LOG_SQL: 'false',
};

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integracion',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          env: entornoPruebas,
          // Una sola base compartida: los archivos corren uno tras otro y cada uno empieza con la base limpia.
          fileParallelism: false,
          globalSetup: ['tests/setup/global-setup.ts'],
          setupFiles: ['tests/setup/por-archivo.ts'],
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
