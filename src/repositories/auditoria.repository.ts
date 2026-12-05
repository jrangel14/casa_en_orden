import type { OpcionesTx } from '../db/sequelize.js';
import { Auditoria } from '../models/index.js';

export type RegistroAuditoria = {
  accion: string;
  entidad: string;
  entidadId?: string | null;
  usuarioId?: string | null;
  hogarId?: string | null;
  datos?: Record<string, unknown> | null;
  ip?: string | null;
};

export const auditoriaRepository = {
  async registrar(r: RegistroAuditoria, { transaction }: OpcionesTx = {}) {
    await Auditoria.create(
      {
        hogarId: r.hogarId ?? null,
        usuarioId: r.usuarioId ?? null,
        accion: r.accion,
        entidad: r.entidad,
        entidadId: r.entidadId ?? null,
        datos: r.datos ?? null,
        ip: r.ip ?? null,
      },
      { transaction },
    );
  },

  /**
   * Al eliminar la cuenta: las filas de auditoría del usuario se conservan (registro de seguridad) pero sin
   * su IP, que es un dato personal.
   */
  async borrarIpDeUsuario(usuarioId: string, { transaction }: OpcionesTx = {}) {
    await Auditoria.scope('todos').update({ ip: null }, { where: { usuarioId }, transaction });
  },
};
