import { fn, literal, Op, Transaction, type WhereOptions } from 'sequelize';
import { sequelize, type OpcionesTx } from '../db/sequelize.js';
import { InvitacionHogar, Perfil, Rol } from '../models/index.js';

export type Invitacion = {
  id: string;
  codigo: string;
  correo: string | null;
  rol: { id: number; codigo: string; nombre: string };
  invitadoPor: { usuarioId: string; nombres: string | null };
  expiraEn: Date;
  fechaCreacion: Date;
};

/** Para unirse: estado calculado con now() de Postgres. */
export type InvitacionParaAceptar = {
  id: string;
  hogarId: string;
  correo: string | null;
  rolId: number;
  aceptada: boolean;
  revocada: boolean;
  vencida: boolean;
};

/** Vigente: no aceptada, no revocada, no vencida (el defaultScope añade estado = 1). */
const VIGENTE: WhereOptions<InvitacionHogar> = {
  aceptadaEn: null,
  revocadaEn: null,
  expiraEn: { [Op.gt]: fn('now') },
};

async function listar(where: WhereOptions<InvitacionHogar>, transaction: OpcionesTx['transaction']) {
  const filas = await InvitacionHogar.findAll({
    where,
    attributes: ['id', 'codigo', 'correo', 'invitadoPorId', 'expiraEn', 'fechaCreacion'],
    include: [
      { model: Rol, as: 'rol', required: true, attributes: ['id', 'codigo', 'nombre'] },
      { model: Perfil, as: 'invitadoPorPerfil', required: false, attributes: ['nombres'] },
    ],
    order: [['fechaCreacion', 'DESC']],
    transaction,
  });
  return filas.map(
    (i): Invitacion => ({
      id: i.id,
      codigo: i.codigo,
      correo: i.correo,
      rol: { id: i.rol!.id, codigo: i.rol!.codigo, nombre: i.rol!.nombre },
      invitadoPor: { usuarioId: i.invitadoPorId, nombres: i.invitadoPorPerfil?.nombres ?? null },
      expiraEn: i.expiraEn,
      fechaCreacion: i.fechaCreacion,
    }),
  );
}

export const invitacionesRepository = {
  /** Crea la invitación con vencimiento de `diasVigencia` días según el reloj de la base. */
  async crear(
    datos: { hogarId: string; codigo: string; correo: string | null; rolId: number; invitadoPorId: string; diasVigencia: number },
    { transaction }: OpcionesTx = {},
  ) {
    const { diasVigencia, ...resto } = datos;
    const invitacion = await InvitacionHogar.create(
      { ...resto, expiraEn: literal(`now() + make_interval(days => ${sequelize.escape(diasVigencia)})`) as unknown as Date },
      { transaction },
    );
    return { id: invitacion.id };
  },

  async obtener(hogarId: string, invitacionId: string, { transaction }: OpcionesTx = {}) {
    const [invitacion] = await listar({ hogarId, id: invitacionId }, transaction);
    return invitacion;
  },

  /** Vigentes del hogar. Con `invitadoPorId`, solo las que creó esa persona (lo que ve un MIEMBRO). */
  listarVigentes(hogarId: string, { invitadoPorId, transaction }: OpcionesTx & { invitadoPorId?: string } = {}) {
    return listar({ hogarId, ...VIGENTE, ...(invitadoPorId && { invitadoPorId }) }, transaction);
  },

  /** Cupo de invitaciones vigentes por hogar. */
  contarVigentes(hogarId: string, { transaction }: OpcionesTx = {}) {
    return InvitacionHogar.count({ where: { hogarId, ...VIGENTE }, transaction });
  },

  /**
   * Revoca solo si sigue vigente (y, con `invitadoPorId`, solo si la creó esa persona).
   * Devuelve false si no existe en ese hogar, no es suya o ya no estaba vigente.
   */
  async revocar(
    hogarId: string,
    invitacionId: string,
    { invitadoPorId, transaction }: OpcionesTx & { invitadoPorId?: string } = {},
  ) {
    const [afectadas] = await InvitacionHogar.update(
      { revocadaEn: fn('now') },
      { where: { hogarId, id: invitacionId, ...VIGENTE, ...(invitadoPorId && { invitadoPorId }) }, transaction },
    );
    return afectadas > 0;
  },

  /**
   * Busca la invitación por código y BLOQUEA su fila (FOR UPDATE) hasta el fin de la transacción:
   * si dos personas usan el mismo código a la vez, la segunda espera y luego la ve ya aceptada.
   */
  async buscarPorCodigoParaAceptar(codigo: string, transaction: Transaction) {
    const fila = await InvitacionHogar.findOne({
      where: { codigo },
      attributes: [
        'id',
        'hogarId',
        'correo',
        'rolId',
        [literal(`("InvitacionHogar"."aceptada_en" IS NOT NULL)`), 'aceptada'],
        [literal(`("InvitacionHogar"."revocada_en" IS NOT NULL)`), 'revocada'],
        [literal(`("InvitacionHogar"."expira_en" <= now())`), 'vencida'],
      ],
      lock: Transaction.LOCK.UPDATE,
      raw: true,
      transaction,
    });
    return (fila as unknown as InvitacionParaAceptar | null) ?? undefined;
  },

  async marcarAceptada(invitacionId: string, usuarioId: string, { transaction }: OpcionesTx = {}) {
    await InvitacionHogar.update(
      { aceptadaEn: fn('now'), aceptadaPorId: usuarioId },
      { where: { id: invitacionId }, transaction },
    );
  },
};
