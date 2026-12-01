import type { Request, Response } from 'express';
import { categoriasService } from '../services/categorias.service.js';
import type { CrearCategoriaEntrada, EditarCategoriaEntrada } from '../schemas/categorias.schema.js';
import { obtenerContexto as contexto } from '../utils/contexto-peticion.js';
import { hogarActual, parametro, usuarioActual } from './comun.js';

export const categoriasController = {
  async listar(req: Request, res: Response) {
    res.json(await categoriasService.listar(hogarActual(req)));
  },

  /** 201 si se creó; 200 si se reactivó una inactiva con el mismo nombre. */
  async crear(req: Request, res: Response) {
    const r = await categoriasService.crear(hogarActual(req), usuarioActual(req), req.body as CrearCategoriaEntrada, contexto(req));
    res.status(r.reactivada ? 200 : 201).json(r.categoria);
  },

  async editar(req: Request, res: Response) {
    res.json(
      await categoriasService.editar(
        hogarActual(req),
        parametro(req, 'categoriaId'),
        usuarioActual(req),
        req.body as EditarCategoriaEntrada,
        contexto(req),
      ),
    );
  },

  async inactivar(req: Request, res: Response) {
    await categoriasService.inactivar(hogarActual(req), parametro(req, 'categoriaId'), usuarioActual(req), contexto(req));
    res.status(204).end();
  },
};
