import type { RequestHandler } from 'express';
import { z } from 'zod';
import { AppError, NoAutorizadoError, ProhibidoError } from '../errors/app-error.js';
import { permisosRepository } from '../repositories/permisos.repository.js';

const uuid = z.uuid();

/**
 * Exige que el usuario autenticado tenga el permiso 'modulo.accion' en el hogar de la URL
 * (`/hogares/:hogarId/...`) y deja req.hogarId. Va después de `autenticar`.
 * Si se usa en un router montado bajo `/hogares/:hogarId`, ese router necesita `Router({ mergeParams: true })`.
 */
export const autorizar =
  (permiso: string): RequestHandler =>
  async (req, _res, next) => {
    if (!req.usuario) throw new NoAutorizadoError();

    const hogarId = req.params.hogarId;
    // Sin esto, un id mal formado llegaría a Postgres como error 500.
    if (typeof hogarId !== 'string' || !uuid.safeParse(hogarId).success) {
      throw new AppError('El identificador del hogar no es válido', 400, 'VALIDACION');
    }

    if (!(await permisosRepository.tienePermiso(req.usuario.id, hogarId, permiso))) {
      throw new ProhibidoError();
    }

    req.hogarId = hogarId;
    next();
  };
