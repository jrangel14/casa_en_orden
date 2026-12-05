import type { Request, Response } from 'express';
import { hogaresService } from '../services/hogares.service.js';
import { hogarActual, usuarioActual } from './comun.js';
import { obtenerContexto as contexto } from '../utils/contexto-peticion.js';
import type {
  CrearHogarEntrada,
  CrearInvitacionEntrada,
  EditarHogarEntrada,
  EditarMiembroEntrada,
  TransferirPropiedadEntrada,
  UnirseEntrada,
} from '../schemas/hogares.schema.js';

// req.body y req.params ya vienen validados por `validate` en las rutas.
export const hogaresController = {
  async crear(req: Request, res: Response) {
    res.status(201).json(await hogaresService.crear(usuarioActual(req), req.body as CrearHogarEntrada, contexto(req)));
  },

  async listar(req: Request, res: Response) {
    res.json(await hogaresService.listarDeUsuario(usuarioActual(req)));
  },

  async obtener(req: Request, res: Response) {
    res.json(await hogaresService.obtenerDetalle(hogarActual(req)));
  },

  async editar(req: Request, res: Response) {
    res.json(
      await hogaresService.editar(hogarActual(req), usuarioActual(req), req.body as EditarHogarEntrada, contexto(req)),
    );
  },

  async unirse(req: Request, res: Response) {
    const { codigo } = req.body as UnirseEntrada;
    res.json(await hogaresService.unirse(usuarioActual(req), codigo, contexto(req)));
  },

  async transferirPropiedad(req: Request, res: Response) {
    const { usuarioId } = req.body as TransferirPropiedadEntrada;
    res.json(await hogaresService.transferirPropiedad(hogarActual(req), usuarioActual(req), usuarioId, contexto(req)));
  },

  async salir(req: Request, res: Response) {
    await hogaresService.salir(hogarActual(req), usuarioActual(req), contexto(req));
    res.status(204).end();
  },

  async crearInvitacion(req: Request, res: Response) {
    res
      .status(201)
      .json(
        await hogaresService.crearInvitacion(
          hogarActual(req),
          usuarioActual(req),
          req.body as CrearInvitacionEntrada,
          contexto(req),
        ),
      );
  },

  async listarInvitaciones(req: Request, res: Response) {
    res.json(await hogaresService.listarInvitaciones(hogarActual(req), usuarioActual(req)));
  },

  async revocarInvitacion(req: Request, res: Response) {
    await hogaresService.revocarInvitacion(
      hogarActual(req),
      req.params.invitacionId as string,
      usuarioActual(req),
      contexto(req),
    );
    res.status(204).end();
  },

  async editarMiembro(req: Request, res: Response) {
    res.json(
      await hogaresService.editarMiembro(
        hogarActual(req),
        req.params.usuarioId as string,
        usuarioActual(req),
        req.body as EditarMiembroEntrada,
        contexto(req),
      ),
    );
  },

  async retirarMiembro(req: Request, res: Response) {
    await hogaresService.retirarMiembro(
      hogarActual(req),
      req.params.usuarioId as string,
      usuarioActual(req),
      contexto(req),
    );
    res.status(204).end();
  },
};
