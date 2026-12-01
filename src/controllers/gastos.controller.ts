import type { Request, Response } from 'express';
import { gastosService } from '../services/gastos.service.js';
import type { CrearGastoEntrada, EditarGastoEntrada, ListarGastosQuery } from '../schemas/gastos.schema.js';
import { obtenerContexto as contexto } from '../utils/contexto-peticion.js';
import { hogarActual, parametro, usuarioActual } from './comun.js';

export const gastosController = {
  async crear(req: Request, res: Response) {
    res.status(201).json(await gastosService.crear(hogarActual(req), usuarioActual(req), req.body as CrearGastoEntrada, contexto(req)));
  },

  async listar(req: Request, res: Response) {
    // La query validada (con pagina/limite por defecto) vive en res.locals.query.
    res.json(await gastosService.listar(hogarActual(req), usuarioActual(req), res.locals.query as ListarGastosQuery));
  },

  async obtener(req: Request, res: Response) {
    res.json(await gastosService.obtener(hogarActual(req), parametro(req, 'gastoId')));
  },

  async editar(req: Request, res: Response) {
    res.json(
      await gastosService.editar(
        hogarActual(req),
        parametro(req, 'gastoId'),
        usuarioActual(req),
        req.body as EditarGastoEntrada,
        contexto(req),
      ),
    );
  },

  async inactivar(req: Request, res: Response) {
    await gastosService.inactivar(hogarActual(req), parametro(req, 'gastoId'), usuarioActual(req), contexto(req));
    res.status(204).end();
  },
};
