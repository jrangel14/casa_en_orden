import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

/**
 * Límite de peticiones por IP (AUTH_RATE_LIMIT_MAX cada AUTH_RATE_LIMIT_VENTANA_MIN minutos).
 * Cada llamada crea un contador independiente: login, registro y refresh no comparten cupo.
 * El conteo vive en memoria del proceso: con varias instancias de la API, cada una lleva el suyo.
 * La IP real detrás del proxy del hosting depende de `trust proxy` en app.ts.
 */
export function limitarPeticionesAuth() {
  const minutos = env.AUTH_RATE_LIMIT_VENTANA_MIN;
  return rateLimit({
    windowMs: minutos * 60 * 1000,
    limit: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: 'draft-8', // RateLimit y RateLimit-Policy; Retry-After en el 429
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        codigo: 'DEMASIADOS_INTENTOS',
        mensaje: `Demasiadas peticiones desde esta conexión. Intenta de nuevo en ${minutos} minutos`,
      });
    },
  });
}
