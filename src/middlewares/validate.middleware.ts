import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

type Esquemas = { body?: ZodType; params?: ZodType; query?: ZodType };

/**
 * Valida body, params y query con Zod antes de llegar al controller.
 * - body: se reemplaza por el resultado (con transformaciones y defaults).
 * - params: se copian los valores validados sobre req.params.
 * - query: en Express 5 `req.query` es un getter que se recalcula en cada acceso (no se puede
 *   reasignar y lo que se le copia se pierde), así que el resultado queda en `res.locals.query`.
 */
export const validate =
  (esquemas: Esquemas): RequestHandler =>
  (req, res, next) => {
    if (esquemas.body) req.body = esquemas.body.parse(req.body ?? {});
    if (esquemas.params) Object.assign(req.params, esquemas.params.parse(req.params));
    if (esquemas.query) res.locals.query = esquemas.query.parse(req.query);
    next();
  };
