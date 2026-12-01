import { fn, literal, type FindAttributeOptions, type WhereOptions } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { Sesion } from '../models/index.js';

export type SesionInfo = {
  id: string;
  usuarioId: string;
  /** Calculado con now() de Postgres, no con el reloj del servidor de la API. */
  expirada: boolean;
  revocadaEn: Date | null;
  /** Segundos desde la revocación según now() de Postgres; null si no está revocada. */
  segundosDesdeRevocacion: number | null;
  /** No nulo = la sesión fue ROTADA. Nulo y revocada = logout, logout-todo o revocación masiva. */
  reemplazadaPorId: string | null;
};

const ATRIBUTOS: FindAttributeOptions = [
  'id',
  'usuarioId',
  'revocadaEn',
  'reemplazadaPorId',
  [literal(`("Sesion"."expira_en" <= now())`), 'expirada'],
  [literal(`extract(epoch FROM now() - "Sesion"."revocada_en")::float8`), 'segundosDesdeRevocacion'],
];

async function buscar(where: WhereOptions<Sesion>, transaction: OpcionesTx['transaction']) {
  const fila = await Sesion.findOne({ where, attributes: ATRIBUTOS, raw: true, transaction });
  return (fila as unknown as SesionInfo | null) ?? undefined;
}

export const sesionesRepository = {
  async crear(
    datos: { usuarioId: string; tokenHash: string; dispositivo: string | null; ip: string | null; expiraEn: Date },
    { transaction }: OpcionesTx = {},
  ) {
    const sesion = await Sesion.create(datos, { transaction });
    return { id: sesion.id };
  },

  /** Busca la sesión por el hash del refresh token, aunque esté revocada (para clasificar el rechazo). */
  buscarPorHash(tokenHash: string, { transaction }: OpcionesTx = {}) {
    return buscar({ tokenHash }, transaction);
  },

  /** Relee una sesión por id (p. ej. tras perder la carrera de rotación, para ver cómo quedó). */
  buscarPorId(id: string, { transaction }: OpcionesTx = {}) {
    return buscar({ id }, transaction);
  },

  /**
   * Revoca la sesión solo si sigue vigente (revocada_en IS NULL; el defaultScope añade estado = 1).
   * Es el punto atómico de la rotación: si dos peticiones llegan con el mismo token, Postgres bloquea la
   * fila y la segunda, al reevaluar el WHERE tras el COMMIT de la primera, no afecta filas.
   */
  async revocarSiVigente(id: string, { transaction }: OpcionesTx = {}) {
    const [afectadas] = await Sesion.update({ revocadaEn: fn('now') }, { where: { id, revocadaEn: null }, transaction });
    return afectadas > 0;
  },

  async marcarReemplazo(id: string, reemplazadaPorId: string, { transaction }: OpcionesTx = {}) {
    await Sesion.update({ reemplazadaPorId }, { where: { id }, transaction });
  },

  async revocarTodasDeUsuario(usuarioId: string, { transaction }: OpcionesTx = {}) {
    const [afectadas] = await Sesion.update(
      { revocadaEn: fn('now') },
      { where: { usuarioId, revocadaEn: null }, transaction },
    );
    return afectadas;
  },
};
