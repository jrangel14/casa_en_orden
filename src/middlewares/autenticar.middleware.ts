import type { RequestHandler } from 'express';
import { ESTADO } from '../constants/estado.js';
import { AppError, NoAutorizadoError } from '../errors/app-error.js';
import { usuariosRepository } from '../repositories/usuarios.repository.js';
import { verificarAccessToken } from '../utils/tokens.js';

/**
 * Exige "Authorization: Bearer <accessToken>" válido y deja req.usuario = { id }.
 * Además verifica en la base (consulta por llave primaria) que el usuario siga activo: una cuenta eliminada
 * pierde el acceso al instante, sin esperar a que venza el access token (15 min). Con bloqueo indefinido
 * responde 423, como el login.
 */
export const autenticar: RequestHandler = async (req, _res, next) => {
  const [esquema, token] = req.get('authorization')?.split(' ') ?? [];
  if (esquema?.toLowerCase() !== 'bearer' || !token) {
    throw new NoAutorizadoError();
  }

  let usuarioId: string;
  try {
    usuarioId = verificarAccessToken(token);
  } catch {
    throw new NoAutorizadoError('Token inválido o expirado');
  }

  const acceso = await usuariosRepository.estadoAcceso(usuarioId);
  if (!acceso || acceso.estado !== ESTADO.ACTIVO) throw new NoAutorizadoError('La sesión ya no es válida');
  if (acceso.bloqueoIndefinido) {
    throw new AppError('Tu cuenta está bloqueada. Contacta al soporte', 423, 'CUENTA_BLOQUEADA', { indefinido: true });
  }

  req.usuario = { id: usuarioId };
  next();
};
