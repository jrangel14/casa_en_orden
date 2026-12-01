import { createHmac, randomBytes } from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';

const ALGORITMO = 'HS256';

/** Access token corto: JWT con { sub: usuarioId }. Devuelve también su fecha de expiración (claim `exp`). */
export function firmarAccessToken(usuarioId: string): { token: string; expiraEn: Date } {
  const token = jwt.sign({}, env.JWT_ACCESS_SECRET, {
    algorithm: ALGORITMO,
    subject: usuarioId,
    // Zod ya garantiza el formato "15m", "1h", "7d".
    expiresIn: env.JWT_ACCESS_EXPIRES as SignOptions['expiresIn'],
  });
  const { exp } = jwt.decode(token) as { exp: number };
  return { token, expiraEn: new Date(exp * 1000) };
}

/** Verifica el access token y devuelve el id del usuario. Lanza si es inválido o expiró. */
export function verificarAccessToken(token: string): string {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: [ALGORITMO] });
  if (typeof payload === 'string' || typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Token sin sujeto');
  }
  return payload.sub;
}

/** Token opaco: 48 bytes aleatorios en base64url (no es JWT). Solo lo recibe el cliente; en la base va su hash. */
export function generarTokenAleatorio(): string {
  return randomBytes(48).toString('base64url');
}

/**
 * Hash para guardar tokens opacos (sesiones hoy; tokens_verificacion después): HMAC-SHA256 en hex con
 * REFRESH_TOKEN_SECRET. Sin el secreto, quien robe la base no puede relacionar un token con su hash.
 * Cambiar el secreto invalida todos los tokens guardados.
 */
export function hashToken(valor: string): string {
  return createHmac('sha256', env.REFRESH_TOKEN_SECRET).update(valor).digest('hex');
}

/** Fecha de expiración del refresh token: ahora + JWT_REFRESH_DAYS. */
export function calcularExpiracionRefresh(): Date {
  return new Date(Date.now() + env.JWT_REFRESH_DAYS * 24 * 60 * 60 * 1000);
}
