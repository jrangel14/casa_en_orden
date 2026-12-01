import type { RequestHandler } from 'express';
import { NoAutorizadoError } from '../errors/app-error.js';
import { verificarAccessToken } from '../utils/tokens.js';

/** Exige "Authorization: Bearer <accessToken>" válido y deja req.usuario = { id }. */
export const autenticar: RequestHandler = (req, _res, next) => {
  const [esquema, token] = req.get('authorization')?.split(' ') ?? [];
  if (esquema?.toLowerCase() !== 'bearer' || !token) {
    throw new NoAutorizadoError();
  }

  try {
    req.usuario = { id: verificarAccessToken(token) };
  } catch {
    throw new NoAutorizadoError('Token inválido o expirado');
  }
  next();
};
