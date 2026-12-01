import { QueryTypes } from 'sequelize';
import { sequelize } from '../db/sequelize.js';
import { Rol } from '../models/index.js';

export const saludRepository = {
  /** Hora de la base y número de roles activos (defaultScope estado = 1). */
  async verificarBaseDatos() {
    const [fila] = await sequelize.query<{ ahora: Date }>('SELECT now() AS ahora', { type: QueryTypes.SELECT });
    return { ahora: fila?.ahora, roles: await Rol.count() };
  },
};
