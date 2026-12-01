import { isIP } from 'node:net';
import type { Request } from 'express';

/** Datos de la petición que los controllers entregan a los services (que no dependen de Express). */
export type ContextoPeticion = { dispositivo: string | null; ip: string | null };

/** User-agent (recortado al largo de `sesiones.dispositivo`) e IP real (ver `trust proxy` en app.ts). */
export function obtenerContexto(req: Request): ContextoPeticion {
  const dispositivo = req.get('user-agent')?.slice(0, 255) || null;
  const ip = req.ip && isIP(req.ip) ? req.ip : null;
  return { dispositivo, ip };
}
