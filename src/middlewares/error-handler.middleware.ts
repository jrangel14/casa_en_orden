import type { ErrorRequestHandler } from 'express';
import { ZodError, type core } from 'zod';
import { AppError } from '../errors/app-error.js';
import { logger } from '../config/logger.js';

type DetalleValidacion = { campo: string | null; mensaje: string };

/**
 * Errores de Zod en formato limpio: [{ campo, mensaje }]. No se devuelven los `issues` crudos
 * (incluyen regex internas y otros datos que el cliente no necesita).
 */
function detallesValidacion(issues: core.$ZodIssue[]): DetalleValidacion[] {
  return issues.flatMap((issue) => {
    const ruta = issue.path.map(String).join('.');
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((k) => ({ campo: ruta ? `${ruta}.${k}` : k, mensaje: 'Campo no permitido' }));
    }
    return [{ campo: ruta || null, mensaje: issue.message }];
  });
}

/** Errores de body-parser (express.json): tienen `type` y `status`. */
function esErrorDeCuerpo(err: unknown): err is { type: string; status: number } {
  return typeof err === 'object' && err !== null && 'type' in err && 'status' in err;
}

// Siempre va de último en app.ts. Express 5 envía aquí los errores de rutas async.
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res
      .status(err.statusCode)
      .json({ codigo: err.codigo, mensaje: err.message, ...(err.detalles && { detalles: err.detalles }) });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ codigo: 'VALIDACION', mensaje: 'Datos inválidos', detalles: detallesValidacion(err.issues) });
    return;
  }
  // Cuerpo mal formado o demasiado grande: es un error del cliente (4xx), no de la API.
  if (esErrorDeCuerpo(err)) {
    if (err.type === 'entity.parse.failed') {
      res.status(400).json({ codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo de la petición no es un JSON válido' });
      return;
    }
    if (err.type === 'entity.too.large') {
      res.status(413).json({ codigo: 'CUERPO_DEMASIADO_GRANDE', mensaje: 'El cuerpo de la petición es demasiado grande' });
      return;
    }
    if (err.status >= 400 && err.status < 500) {
      res.status(err.status).json({ codigo: 'PETICION_INVALIDA', mensaje: 'La petición no se pudo procesar' });
      return;
    }
  }
  logger.error({ err, ruta: req.originalUrl }, 'Error no controlado');
  res.status(500).json({ codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado' });
};
