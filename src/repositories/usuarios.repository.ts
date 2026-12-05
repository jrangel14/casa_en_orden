import { fn, Op, Transaction } from 'sequelize';
import type { OpcionesTx } from '../db/sequelize.js';
import { ESTADO } from '../constants/estado.js';
import { DispositivoPush, Hogar, MiembroHogar, Perfil, Sesion, TokenVerificacion, Usuario } from '../models/index.js';

/** Uso interno del service: incluye el hash, que NUNCA sale en una respuesta. */
export type UsuarioCredenciales = {
  id: string;
  correo: string;
  /** NULL solo en cuentas eliminadas, que no llegan aquí (se filtran por estado = 1). */
  contrasenaHash: string | null;
  intentosFallidos: number;
  /** Minutos que faltan de un bloqueo temporal (reloj de la base); null si no hay bloqueo temporal. */
  minutosBloqueo: number | null;
  /** bloqueado_hasta = 'infinity'. */
  bloqueoIndefinido: boolean;
};

export type PerfilUsuario = {
  id: string;
  correo: string;
  correoVerificadoEn: Date | null;
  /** correo_verificado_en no es NULL (D-52). Por ahora el login no lo exige. */
  correoVerificado: boolean;
  nombres: string;
  apellidos: string | null;
  telefono: string | null;
  fotoUrl: string | null;
  idioma: string;
  zonaHoraria: string;
  moneda: string;
  notificacionesPush: boolean;
  notificacionesCorreo: boolean;
  hogarPredeterminadoId: string | null;
  /** Política de tratamiento de datos aceptada (null si aún no la aceptó: cuentas anteriores a D-51). */
  politicaDatos: { version: string; aceptadaEn: Date } | null;
};

/** Exportación de datos personales (Ley 1581, derecho de consulta). Sin hashes ni tokens. */
export type DatosPersonales = {
  cuenta: { id: string; correo: string; correoVerificadoEn: Date | null; fechaCreacion: Date; ultimoAcceso: Date | null };
  perfil: Omit<PerfilUsuario, 'id' | 'correo' | 'correoVerificadoEn' | 'correoVerificado' | 'politicaDatos'>;
  politicaDatos: PerfilUsuario['politicaDatos'];
  sesionesAbiertas: { dispositivo: string | null; ip: string | null; fechaCreacion: Date; expiraEn: Date }[];
  dispositivosPush: { plataforma: string; ultimoUso: Date; fechaCreacion: Date }[];
};

/**
 * Estado del bloqueo medido con la hora de la BASE (`ahoraDb` = now() de Postgres), no con el reloj del
 * servidor de la API (D-21). Sequelize entrega `bloqueado_hasta = 'infinity'` como `Infinity`.
 */
function estadoBloqueo(bloqueadoHasta: Date | number | null, ahoraDb: Date) {
  if (bloqueadoHasta === Infinity) return { minutosBloqueo: null, bloqueoIndefinido: true };
  if (bloqueadoHasta instanceof Date && bloqueadoHasta > ahoraDb) {
    return { minutosBloqueo: Math.ceil((bloqueadoHasta.getTime() - ahoraDb.getTime()) / 60_000), bloqueoIndefinido: false };
  }
  return { minutosBloqueo: null, bloqueoIndefinido: false };
}

/** Atributo con la hora de la base, para medir bloqueos y vencimientos contra el reloj de Postgres. */
const AHORA_DB = [fn('now'), 'ahoraDb'] as const;

const ATRIBUTOS_PERFIL = [
  'nombres',
  'apellidos',
  'telefono',
  'fotoUrl',
  'idioma',
  'zonaHoraria',
  'moneda',
  'notificacionesPush',
  'notificacionesCorreo',
  'hogarPredeterminadoId',
] as const;

/** Credenciales y estado del bloqueo de un usuario ACTIVO (defaultScope estado = 1). */
async function buscarCredenciales(
  where: { correo: string } | { id: string },
  { transaction }: OpcionesTx,
): Promise<UsuarioCredenciales | undefined> {
  const fila = (await Usuario.findOne({
    where,
    attributes: ['id', 'correo', 'contrasenaHash', 'intentosFallidos', 'bloqueadoHasta', [...AHORA_DB]],
    raw: true,
    transaction,
  })) as unknown as (Omit<UsuarioCredenciales, 'minutosBloqueo' | 'bloqueoIndefinido'> & {
    bloqueadoHasta: Date | number | null;
    ahoraDb: Date;
  }) | null;
  if (!fila) return undefined;
  const { bloqueadoHasta, ahoraDb, ...credenciales } = fila;
  return { ...credenciales, ...estadoBloqueo(bloqueadoHasta, ahoraDb) };
}

export const usuariosRepository = {
  /** Solo usuarios con estado 1: un eliminado (-1) no existe para el login. */
  buscarCredencialesPorCorreo(correo: string, opciones: OpcionesTx = {}) {
    return buscarCredenciales({ correo }, opciones);
  },

  /** Igual que por correo, por id (confirmar la contraseña de quien ya inició sesión). */
  buscarCredencialesPorId(id: string, opciones: OpcionesTx = {}) {
    return buscarCredenciales({ id }, opciones);
  },

  /** Para refrescar sesión: existe y está activo, o tiene bloqueo indefinido. Incluye eliminados. */
  async estadoAcceso(usuarioId: string, { transaction }: OpcionesTx = {}) {
    const fila = (await Usuario.scope('todos').findOne({
      where: { id: usuarioId },
      attributes: ['estado', 'bloqueadoHasta'],
      raw: true,
      transaction,
    })) as unknown as { estado: number; bloqueadoHasta: Date | number | null } | null;
    if (!fila) return undefined;
    return { estado: fila.estado, bloqueoIndefinido: fila.bloqueadoHasta === Infinity };
  },

  /**
   * Bloquea la fila del usuario (SELECT ... FOR UPDATE) hasta el fin de la transacción. Se usa antes de
   * validar cupos por usuario, para que dos peticiones simultáneas no se los salten.
   */
  async bloquear(usuarioId: string, transaction: Transaction) {
    const fila = await Usuario.findOne({
      where: { id: usuarioId },
      attributes: ['id'],
      lock: Transaction.LOCK.UPDATE,
      raw: true,
      transaction,
    });
    return Boolean(fila);
  },

  /** Crea el usuario con la versión de la política que aceptó y la hora de la base como fecha de aceptación. */
  async crear(
    datos: { correo: string; contrasenaHash: string; politicaDatosVersion: string },
    { transaction }: OpcionesTx = {},
  ) {
    const usuario = await Usuario.create(
      { ...datos, politicaDatosAceptadaEn: fn('now') as unknown as Date },
      { transaction },
    );
    return { id: usuario.id };
  },

  async crearPerfil(
    datos: { usuarioId: string; nombres: string; apellidos: string | null },
    { transaction }: OpcionesTx = {},
  ) {
    await Perfil.create(datos, { transaction });
  },

  /**
   * Suma un intento fallido. Al llegar a `maxIntentos` bloquea `minutosBloqueo` minutos (desde la hora de
   * la base) y reinicia el contador. Si la cuenta ya está bloqueada no cambia nada (ni suma ni extiende) y
   * devuelve undefined. Devuelve los minutos de bloqueo resultantes (null si no quedó bloqueada).
   * Debe llamarse dentro de una transacción: lee la fila con FOR UPDATE, así dos intentos simultáneos
   * no se pisan.
   */
  async registrarIntentoFallido(id: string, maxIntentos: number, minutosBloqueo: number, { transaction }: OpcionesTx = {}) {
    const fila = (await Usuario.findOne({
      where: { id },
      attributes: ['intentosFallidos', 'bloqueadoHasta', [...AHORA_DB]],
      ...(transaction && { lock: Transaction.LOCK.UPDATE }),
      raw: true,
      transaction,
    })) as unknown as { intentosFallidos: number; bloqueadoHasta: Date | number | null; ahoraDb: Date } | null;
    if (!fila) return undefined;
    const actual = estadoBloqueo(fila.bloqueadoHasta, fila.ahoraDb);
    if (actual.bloqueoIndefinido || actual.minutosBloqueo !== null) return undefined;

    const intentos = fila.intentosFallidos + 1;
    if (intentos >= maxIntentos) {
      const hasta = new Date(fila.ahoraDb.getTime() + minutosBloqueo * 60_000);
      await Usuario.update({ intentosFallidos: 0, bloqueadoHasta: hasta }, { where: { id }, transaction });
      return { minutosBloqueo };
    }
    await Usuario.update({ intentosFallidos: intentos }, { where: { id }, transaction });
    return { minutosBloqueo: null };
  },

  async registrarAccesoExitoso(id: string, { transaction }: OpcionesTx = {}) {
    await Usuario.update(
      { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: fn('now') },
      { where: { id }, transaction },
    );
  },

  async obtenerPerfil(usuarioId: string, { transaction }: OpcionesTx = {}): Promise<PerfilUsuario | undefined> {
    const usuario = await Usuario.findOne({
      where: { id: usuarioId },
      attributes: ['id', 'correo', 'correoVerificadoEn', 'politicaDatosVersion', 'politicaDatosAceptadaEn'],
      include: [{ model: Perfil, as: 'perfil', required: true, attributes: [...ATRIBUTOS_PERFIL] }],
      transaction,
    });
    if (!usuario?.perfil) return undefined;
    const { id, correo, correoVerificadoEn, politicaDatosVersion, politicaDatosAceptadaEn } = usuario.get({ plain: true });
    const p = usuario.perfil.get({ plain: true });
    return {
      id,
      correo,
      correoVerificadoEn,
      correoVerificado: correoVerificadoEn != null,
      nombres: p.nombres,
      apellidos: p.apellidos,
      telefono: p.telefono,
      fotoUrl: p.fotoUrl,
      idioma: p.idioma,
      zonaHoraria: p.zonaHoraria,
      moneda: p.moneda,
      notificacionesPush: p.notificacionesPush,
      notificacionesCorreo: p.notificacionesCorreo,
      hogarPredeterminadoId: p.hogarPredeterminadoId,
      politicaDatos:
        politicaDatosVersion && politicaDatosAceptadaEn ? { version: politicaDatosVersion, aceptadaEn: politicaDatosAceptadaEn } : null,
    };
  },

  /** Datos personales para exportar (solo cuentas activas). */
  async datosPersonales(usuarioId: string): Promise<DatosPersonales | undefined> {
    const perfil = await usuariosRepository.obtenerPerfil(usuarioId);
    const cuenta = await Usuario.findOne({
      where: { id: usuarioId },
      attributes: ['id', 'correo', 'correoVerificadoEn', 'fechaCreacion', 'ultimoAcceso'],
      raw: true,
    });
    if (!perfil || !cuenta) return undefined;
    const [sesiones, dispositivos, ahora] = await Promise.all([
      Sesion.findAll({
        where: { usuarioId, revocadaEn: null },
        attributes: ['dispositivo', 'ip', 'fechaCreacion', 'expiraEn'],
        order: [['fechaCreacion', 'DESC']],
        raw: true,
      }),
      DispositivoPush.findAll({
        where: { usuarioId },
        attributes: ['plataforma', 'ultimoUso', 'fechaCreacion'],
        order: [['fechaCreacion', 'DESC']],
        raw: true,
      }),
      Usuario.findOne({ where: { id: usuarioId }, attributes: [[...AHORA_DB]], raw: true }) as unknown as Promise<{ ahoraDb: Date }>,
    ]);
    const { id: _id, correo: _c, correoVerificadoEn: _v, correoVerificado: _cv, politicaDatos, ...datosPerfil } = perfil;
    return {
      cuenta: {
        id: cuenta.id,
        correo: cuenta.correo,
        correoVerificadoEn: cuenta.correoVerificadoEn ?? null,
        fechaCreacion: cuenta.fechaCreacion,
        ultimoAcceso: cuenta.ultimoAcceso ?? null,
      },
      perfil: datosPerfil,
      politicaDatos,
      // Abiertas = no revocadas y sin vencer (hora de la base, D-21).
      sesionesAbiertas: sesiones
        .filter((s) => s.expiraEn > ahora.ahoraDb)
        .map((s) => ({ dispositivo: s.dispositivo, ip: s.ip, fechaCreacion: s.fechaCreacion, expiraEn: s.expiraEn })),
      dispositivosPush: dispositivos.map((d) => ({ plataforma: d.plataforma, ultimoUso: d.ultimoUso, fechaCreacion: d.fechaCreacion })),
    };
  },

  /**
   * Anonimiza la cuenta (Ley 1581): correo reemplazable `eliminado+<id>@casaenorden.invalid` (libera el
   * original), sin hash, sin datos de acceso y estado -1; el perfil queda como "Usuario eliminado" sin datos
   * personales. Solo afecta cuentas activas. Devuelve false si no había una.
   */
  async anonimizar(usuarioId: string, { transaction }: OpcionesTx = {}) {
    const [afectadas] = await Usuario.update(
      {
        correo: `eliminado+${usuarioId}@casaenorden.invalid`,
        contrasenaHash: null,
        correoVerificadoEn: null,
        intentosFallidos: 0,
        bloqueadoHasta: null,
        ultimoAcceso: null,
        estado: ESTADO.INACTIVO,
      },
      { where: { id: usuarioId }, transaction },
    );
    if (afectadas === 0) return false;
    await Perfil.update(
      {
        nombres: 'Usuario eliminado',
        apellidos: null,
        telefono: null,
        fotoUrl: null,
        hogarPredeterminadoId: null,
        notificacionesPush: false,
        notificacionesCorreo: false,
        estado: ESTADO.INACTIVO,
      },
      { where: { usuarioId }, transaction },
    );
    return true;
  },

  /** Marca el correo como verificado (hora de la base), solo si aún no lo estaba. */
  async marcarCorreoVerificado(id: string, { transaction }: OpcionesTx = {}) {
    await Usuario.update(
      { correoVerificadoEn: fn('now') as unknown as Date },
      { where: { id, correoVerificadoEn: null }, transaction },
    );
  },

  /**
   * Contraseña nueva (hash argon2id ya calculado) tras restablecerla: reinicia los intentos y quita el
   * bloqueo TEMPORAL. El bloqueo indefinido ('infinity', lo pone un administrador) se conserva.
   */
  async cambiarContrasena(id: string, contrasenaHash: string, { transaction }: OpcionesTx = {}) {
    await Usuario.update({ contrasenaHash, intentosFallidos: 0 }, { where: { id }, transaction });
    await Usuario.update(
      { bloqueadoHasta: null },
      { where: { id, bloqueadoHasta: { [Op.ne]: Infinity as unknown as Date } }, transaction },
    );
  },

  /** Dispositivos push y tokens de verificación del usuario quedan inactivos (estado -1). */
  async inactivarDispositivosYTokens(usuarioId: string, { transaction }: OpcionesTx = {}) {
    await DispositivoPush.update({ estado: ESTADO.INACTIVO }, { where: { usuarioId }, transaction });
    await TokenVerificacion.update({ estado: ESTADO.INACTIVO }, { where: { usuarioId }, transaction });
  },

  /** Zona horaria del perfil (puede venir vacía; el llamador aplica America/Bogota por defecto). */
  async obtenerZonaHoraria(usuarioId: string, { transaction }: OpcionesTx = {}) {
    const fila = await Perfil.findOne({ where: { usuarioId }, attributes: ['zonaHoraria'], raw: true, transaction });
    return fila?.zonaHoraria;
  },

  async obtenerCorreo(usuarioId: string, { transaction }: OpcionesTx = {}) {
    const fila = await Usuario.findOne({ where: { id: usuarioId }, attributes: ['correo'], raw: true, transaction });
    return fila?.correo;
  },

  /** Id del usuario activo con ese correo (ya en minúsculas), si existe. */
  async buscarIdPorCorreo(correo: string, { transaction }: OpcionesTx = {}) {
    const fila = await Usuario.findOne({ where: { correo }, attributes: ['id'], raw: true, transaction });
    return fila?.id;
  },

  /** Pone este hogar como predeterminado solo si el perfil aún no tiene uno. */
  async asignarHogarPredeterminadoSiVacio(usuarioId: string, hogarId: string, { transaction }: OpcionesTx = {}) {
    await Perfil.update(
      { hogarPredeterminadoId: hogarId },
      { where: { usuarioId, hogarPredeterminadoId: null }, transaction },
    );
  },

  /** Al salir de un hogar: si era su predeterminado, pasa a otro hogar activo del usuario (o queda vacío). */
  async reemplazarHogarPredeterminado(usuarioId: string, hogarSalienteId: string, { transaction }: OpcionesTx = {}) {
    const otro = await MiembroHogar.findOne({
      where: { usuarioId, hogarId: { [Op.ne]: hogarSalienteId } },
      attributes: ['hogarId'],
      include: [{ model: Hogar, as: 'hogar', required: true, attributes: [] }],
      order: [['fechaIngreso', 'ASC']],
      transaction,
    });
    await Perfil.update(
      { hogarPredeterminadoId: otro?.hogarId ?? null },
      { where: { usuarioId, hogarPredeterminadoId: hogarSalienteId }, transaction },
    );
  },
};
