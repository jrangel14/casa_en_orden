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
};
