import { VwPermisoMiembro } from '../models/index.js';

export const permisosRepository = {
  /**
   * ¿El usuario es miembro activo del hogar y su rol (activo) incluye el permiso 'modulo.accion'?
   * Se lee de la vista `vw_permisos_miembro` (modelo VwPermisoMiembro), que aplica exactamente las mismas
   * condiciones que la función `fn_tiene_permiso` de la base.
   */
  async tienePermiso(usuarioId: string, hogarId: string, permiso: string) {
    return (await VwPermisoMiembro.count({ where: { usuarioId, hogarId, permiso } })) > 0;
  },
};
