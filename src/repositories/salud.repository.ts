import { col, fn } from 'sequelize';
import { Rol } from '../models/index.js';

export const saludRepository = {
  /** Hora de la base y número de roles activos, en una sola consulta (agregación sobre `roles`). */
  async verificarBaseDatos() {
    const fila = (await Rol.findOne({
      attributes: [
        [fn('now'), 'ahora'],
        [fn('count', col('id')), 'roles'],
      ],
      raw: true,
    })) as unknown as { ahora: Date; roles: string };
    return { ahora: fila.ahora, roles: Number(fila.roles) };
  },
};
