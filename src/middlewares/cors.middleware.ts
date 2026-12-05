import cors from 'cors';
import { env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';

/**
 * CORS con lista blanca (CORS_ORIGENES). Sin encabezado Origin (app nativa, curl, healthcheck) la
 * petición pasa sin cabeceras CORS. Con un Origin fuera de la lista se responde 403 ORIGEN_NO_PERMITIDO
 * (también en el preflight OPTIONS) y la petición no llega a las rutas.
 */
export function corsConLista(origenes: readonly string[] = env.CORS_ORIGENES) {
  const permitidos = new Set(origenes);
  return cors({
    origin: (origen, callback) => {
      if (!origen || permitidos.has(origen)) return callback(null, origen ?? false);
      callback(new AppError('Origen no permitido', 403, 'ORIGEN_NO_PERMITIDO'));
    },
    maxAge: 600, // segundos que el navegador puede guardar el preflight
  });
}
