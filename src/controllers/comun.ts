import type { Request } from 'express';
import { NoAutorizadoError, ProhibidoError } from '../errors/app-error.js';

/** Id del usuario autenticado (lo pone `autenticar`). */
export function usuarioActual(req: Request): string {
  if (!req.usuario) throw new NoAutorizadoError();
  return req.usuario.id;
}

/** Hogar ya validado contra el permiso (lo pone `autorizar`). Nunca se toma del body. */
export function hogarActual(req: Request): string {
  if (!req.hogarId) throw new ProhibidoError();
  return req.hogarId;
}

/** Parámetro de ruta ya validado como uuid por `validate({ params })`. */
export function parametro(req: Request, nombre: string): string {
  return req.params[nombre] as string;
}
