import type { Request, Response } from 'express';
import { saldosService } from '../services/saldos.service.js';
import type { SaldoMensualQuery } from '../schemas/liquidaciones.schema.js';
import { hogarActual, usuarioActual } from './comun.js';

export const saldosController = {
  async obtener(req: Request, res: Response) {
    res.json(await saldosService.obtenerDeHogar(hogarActual(req)));
  },

  async mensual(req: Request, res: Response) {
    // La query validada vive en res.locals.query (en Express 5 no se puede reasignar req.query).
    res.json(await saldosService.mensual(hogarActual(req), usuarioActual(req), res.locals.query as SaldoMensualQuery));
  },
};
