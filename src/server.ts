import { crearApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { sequelize } from './db/sequelize.js';

// Conectar a la base ANTES de escuchar: la primera petición no paga el costo de abrir la conexión
// (SSL + pooler de Supabase) y, si la base no responde, se ve al arrancar y no en la primera llamada.
try {
  const inicio = Date.now();
  await sequelize.authenticate();
  logger.info(`Base de datos conectada (${Date.now() - inicio} ms)`);
} catch (error) {
  logger.fatal({ err: error }, 'No se pudo conectar a la base de datos');
  process.exit(1);
}

const servidor = crearApp().listen(env.PORT, () => {
  logger.info(`API Casa en Orden escuchando en http://localhost:${env.PORT}/api/v1`);
});

// Cierre ordenado: termina las peticiones en curso y libera las conexiones.
const cerrar = () => {
  servidor.close(async () => {
    await sequelize.close();
    process.exit(0);
  });
};
process.on('SIGTERM', cerrar);
process.on('SIGINT', cerrar);
