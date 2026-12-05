import type { Request, Response } from 'express';
import { authService } from '../services/auth.service.js';
import type {
  LoginEntrada,
  OlvideContrasenaEntrada,
  RefreshTokenEntrada,
  RegistroEntrada,
  RestablecerContrasenaEntrada,
  VerificarCorreoEntrada,
} from '../schemas/auth.schema.js';
import { NoAutorizadoError } from '../errors/app-error.js';
import { obtenerContexto as contexto } from '../utils/contexto-peticion.js';
import { usuarioActual } from './comun.js';

// req.body ya viene validado y transformado por `validate` en las rutas.
export const authController = {
  async registro(req: Request, res: Response) {
    res.status(201).json(await authService.registrar(req.body as RegistroEntrada, contexto(req)));
  },

  async verificarCorreo(req: Request, res: Response) {
    const { codigo } = req.body as VerificarCorreoEntrada;
    res.json(await authService.verificarCorreo(usuarioActual(req), codigo, contexto(req)));
  },

  async reenviarVerificacion(req: Request, res: Response) {
    res.status(202).json(await authService.reenviarVerificacion(usuarioActual(req), contexto(req)));
  },

  olvideContrasena(req: Request, res: Response) {
    const { correo } = req.body as OlvideContrasenaEntrada;
    res.status(202).json(authService.olvideContrasena(correo, contexto(req)));
  },

  async restablecerContrasena(req: Request, res: Response) {
    res.json(await authService.restablecerContrasena(req.body as RestablecerContrasenaEntrada, contexto(req)));
  },

  async login(req: Request, res: Response) {
    res.json(await authService.iniciarSesion(req.body as LoginEntrada, contexto(req)));
  },

  async refresh(req: Request, res: Response) {
    const { refreshToken } = req.body as RefreshTokenEntrada;
    res.json(await authService.refrescar(refreshToken, contexto(req)));
  },

  async logout(req: Request, res: Response) {
    const { refreshToken } = req.body as RefreshTokenEntrada;
    await authService.cerrarSesion(refreshToken, contexto(req));
    res.status(204).end();
  },

  async logoutTodo(req: Request, res: Response) {
    if (!req.usuario) throw new NoAutorizadoError();
    await authService.cerrarTodasLasSesiones(req.usuario.id, contexto(req));
    res.status(204).end();
  },

  async yo(req: Request, res: Response) {
    if (!req.usuario) throw new NoAutorizadoError();
    res.json(await authService.obtenerUsuarioActual(req.usuario.id));
  },
};
