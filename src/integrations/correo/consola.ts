import { logger } from '../../config/logger.js';
import type { MensajeCorreo, ProveedorCorreo } from './tipos.js';

/** Desarrollo: no envía nada; escribe el asunto (que trae el código) en el log. Prohibido en producción (env.ts). */
export const correoConsola: ProveedorCorreo = {
  nombre: 'consola',
  async enviar(m: MensajeCorreo) {
    logger.info(`[correo] Para ${m.para}: ${m.asunto}`);
  },
};
