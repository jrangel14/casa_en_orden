import { QueryTypes } from 'sequelize';
import { sequelize } from '../db/sequelize.js';

export const permisosRepository = {
  /** fn_tiene_permiso: miembro activo del hogar cuyo rol (activo) incluye el permiso 'modulo.accion'. */
  async tienePermiso(usuarioId: string, hogarId: string, permiso: string) {
    const [fila] = await sequelize.query<{ tiene: boolean }>(
      'SELECT fn_tiene_permiso(:usuarioId, :hogarId, :permiso) AS tiene',
      { replacements: { usuarioId, hogarId, permiso }, type: QueryTypes.SELECT },
    );
    return fila?.tiene === true;
  },
};
