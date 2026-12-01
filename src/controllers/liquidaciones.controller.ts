import type { Request, Response } from 'express';
import { liquidacionesService } from '../services/liquidaciones.service.js';
import type { CrearLiquidacionEntrada, ListarLiquidacionesQuery } from '../schemas/liquidaciones.schema.js';
import { obtenerContexto as contexto } from '../utils/contexto-peticion.js';
import { hogarActual, parametro, usuarioActual } from './comun.js';

export const liquidacionesController = {
  /** 201 con { liquidacion, saldos, advertencia? }. */
  async crear(req: Request, res: Response) {
    res
      .status(201)
      .json(await liquidacionesService.crear(hogarActual(req), usuarioActual(req), req.body as CrearLiquidacionEntrada, contexto(req)));
  },

  async listar(req: Request, res: Response) {
    res.json(await liquidacionesService.listar(hogarActual(req), res.locals.query as ListarLiquidacionesQuery));
  },

  async anular(req: Request, res: Response) {
    await liquidacionesService.anular(hogarActual(req), parametro(req, 'liquidacionId'), usuarioActual(req), contexto(req));
    res.status(204).end();
  },
};
