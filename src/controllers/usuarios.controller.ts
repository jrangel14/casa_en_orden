import type { Request, Response } from 'express';
import { usuariosService } from '../services/usuarios.service.js';
import type { EliminarCuentaEntrada } from '../schemas/usuarios.schema.js';
import { obtenerContexto as contexto } from '../utils/contexto-peticion.js';
import { usuarioActual } from './comun.js';

export const usuariosController = {
  async eliminarCuenta(req: Request, res: Response) {
    const { contrasena } = req.body as EliminarCuentaEntrada;
    await usuariosService.eliminarCuenta(usuarioActual(req), contrasena, contexto(req));
    res.status(204).end();
  },

  async exportarDatos(req: Request, res: Response) {
    const datos = await usuariosService.exportarDatos(usuarioActual(req));
    res.attachment('mis-datos-casa-en-orden.json').json(datos);
  },
};
