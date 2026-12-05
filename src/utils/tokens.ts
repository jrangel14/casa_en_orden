import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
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

/**
 * Hash de un código de 6 dígitos: HMAC de "<id de la fila>:<código>" (D-52). Con solo un millón de códigos
 * posibles, el HMAC del código solo se repetiría entre usuarios y chocaría con el UNIQUE de token_hash;
 * con el id, cada fila tiene su propio hash.
 */
export function hashCodigo(tokenId: string, codigo: string): string {
  return hashToken(`${tokenId}:${codigo}`);
}

/** Compara el código con el hash guardado en tiempo constante (crypto.timingSafeEqual). */
export function codigoCoincide(tokenHash: string, tokenId: string, codigo: string): boolean {
  const esperado = Buffer.from(tokenHash, 'hex');
  const recibido = Buffer.from(hashCodigo(tokenId, codigo), 'hex');
  return esperado.length === recibido.length && timingSafeEqual(esperado, recibido);
}

/** Fecha de expiración del refresh token: ahora + JWT_REFRESH_DAYS. */
export function calcularExpiracionRefresh(): Date {
  return new Date(Date.now() + env.JWT_REFRESH_DAYS * 24 * 60 * 60 * 1000);
}
