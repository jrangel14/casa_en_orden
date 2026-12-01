import type { Request, Response } from 'express';
import { serviciosService } from '../services/servicios.service.js';
import type { CrearServicioEntrada, EditarServicioEntrada, ListarServiciosQuery } from '../schemas/servicios.schema.js';
import { obtenerContexto as contexto } from '../utils/contexto-peticion.js';
import { hogarActual, parametro, usuarioActual } from './comun.js';

export const serviciosController = {
  async listar(req: Request, res: Response) {
    // La query validada vive en res.locals.query (en Express 5 no se puede reasignar req.query).
    const { periodo } = (res.locals.query ?? {}) as ListarServiciosQuery;
    res.json(await serviciosService.listar(hogarActual(req), usuarioActual(req), periodo));
  },

  async crear(req: Request, res: Response) {
    res
      .status(201)
      .json(await serviciosService.crear(hogarActual(req), usuarioActual(req), req.body as CrearServicioEntrada, contexto(req)));
  },

  async editar(req: Request, res: Response) {
    res.json(
      await serviciosService.editar(
        hogarActual(req),
        parametro(req, 'servicioId'),
        usuarioActual(req),
        req.body as EditarServicioEntrada,
        contexto(req),
      ),
    );
  },

  async inactivar(req: Request, res: Response) {
    await serviciosService.inactivar(hogarActual(req), parametro(req, 'servicioId'), usuarioActual(req), contexto(req));
    res.status(204).end();
  },
};
