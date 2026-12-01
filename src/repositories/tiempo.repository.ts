import { col, fn } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { Rol } from '../models/index.js';

/**
 * Hora de la base (now() de Postgres), la única fuente de verdad del tiempo (D-21), sin SQL a mano.
 * Se usa cuando no hay una fila a la cual pedirle `[fn('now'), 'ahoraDb']` (p. ej. antes de un INSERT).
 * Es una agregación sobre `roles`: siempre devuelve exactamente una fila, aunque la tabla esté vacía.
 */
export const tiempoRepository = {
  async ahora({ transaction }: OpcionesTx = {}): Promise<Date> {
    const fila = (await Rol.unscoped().findOne({
      attributes: [
        [fn('now'), 'ahora'],
        [fn('count', col('id')), 'n'],
      ],
      raw: true,
      transaction,
    })) as unknown as { ahora: Date };
    return fila.ahora;
  },
};
