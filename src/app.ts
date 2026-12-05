import './config/zod.js';
import type { IncomingMessage } from 'node:http';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import routes from './routes/index.js';
import { notFound } from './middlewares/not-found.middleware.js';
import { errorHandler } from './middlewares/error-handler.middleware.js';
import { corsConLista } from './middlewares/cors.middleware.js';

/** Tope del cuerpo JSON. Los archivos (Excel, fotos de facturas) irán por su propia ruta multipart. */
export const LIMITE_JSON = '100kb';

/** Dentro de un sub-router `req.url` es relativa ("/"); Express guarda la ruta completa en originalUrl. */
function rutaCompleta(req: IncomingMessage) {
  return (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url;
}

export function crearApp() {
  const app = express();

  // Proxies de confianza para tomar la IP real de X-Forwarded-For (1 = el proxy del hosting).
  // Con 0 (local, sin proxy) se ignora el encabezado: así el cliente no puede falsear su IP.
  app.set('trust proxy', env.TRUST_PROXY);

  // El logger va PRIMERO: así también quedan registradas las peticiones que fallan antes de llegar a las
  // rutas (JSON mal formado, cuerpo demasiado grande, CORS).
  app.use(
    pinoHttp({
      logger,
      // Una línea por petición: método, ruta completa, estado y duración (sin volcar todas las cabeceras).
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url, ip: req.remoteAddress }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : 'info'),
      customSuccessMessage: (req, res, ms) => `${req.method} ${rutaCompleta(req)} → ${res.statusCode} (${Math.round(ms)} ms)`,
      customErrorMessage: (req, res, err) => `${req.method} ${rutaCompleta(req)} → ${res.statusCode}: ${err.message}`,
    }),
  );
  app.use(helmet());
  app.use(corsConLista());
  app.use(express.json({ limit: LIMITE_JSON }));

  app.use('/api/v1', routes);

  app.use(notFound);
  app.use(errorHandler); // siempre al final

  return app;
}
