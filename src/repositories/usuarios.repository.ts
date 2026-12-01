import { fn, literal, Op, Transaction } from 'sequelize';
import { sequelize, type OpcionesTx } from '../db/sequelize.js';
import { Hogar, MiembroHogar, Perfil, Usuario } from '../models/index.js';

/** Uso interno del service: incluye el hash, que NUNCA sale en una respuesta. */
export type UsuarioCredenciales = {
  id: string;
  correo: string;
  contrasenaHash: string;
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
};

// Los bloqueos se miden con now() de Postgres, no con el reloj del servidor de la API (D-21).
const MINUTOS_BLOQUEO = literal(`
  CASE WHEN "Usuario"."bloqueado_hasta" > now() AND "Usuario"."bloqueado_hasta" <> 'infinity'
       THEN ceil(extract(epoch FROM "Usuario"."bloqueado_hasta" - now()) / 60)::int END`);
const BLOQUEO_INDEFINIDO = literal(`COALESCE("Usuario"."bloqueado_hasta" = 'infinity', false)`);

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

export const usuariosRepository = {
  /** Solo usuarios con estado 1: un eliminado (-1) no existe para el login. */
  async buscarCredencialesPorCorreo(correo: string, { transaction }: OpcionesTx = {}) {
    const fila = await Usuario.findOne({
      where: { correo },
      attributes: [
        'id',
        'correo',
        'contrasenaHash',
        'intentosFallidos',
        [MINUTOS_BLOQUEO, 'minutosBloqueo'],
        [BLOQUEO_INDEFINIDO, 'bloqueoIndefinido'],
      ],
      raw: true,
      transaction,
    });
    return (fila as unknown as UsuarioCredenciales | null) ?? undefined;
  },

  /** Para refrescar sesión: existe y está activo, o tiene bloqueo indefinido. Incluye eliminados. */
  async estadoAcceso(usuarioId: string, { transaction }: OpcionesTx = {}) {
    const fila = await Usuario.scope('todos').findOne({
      where: { id: usuarioId },
      attributes: ['estado', [BLOQUEO_INDEFINIDO, 'bloqueoIndefinido']],
      raw: true,
      transaction,
    });
    return (fila as unknown as { estado: number; bloqueoIndefinido: boolean } | null) ?? undefined;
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

  async crear(datos: { correo: string; contrasenaHash: string }, { transaction }: OpcionesTx = {}) {
    const usuario = await Usuario.create(datos, { transaction });
    return { id: usuario.id };
  },

  async crearPerfil(
    datos: { usuarioId: string; nombres: string; apellidos: string | null },
    { transaction }: OpcionesTx = {},
  ) {
    await Perfil.create(datos, { transaction });
  },

  /**
   * Suma un intento fallido. Al llegar a `maxIntentos` bloquea `minutosBloqueo` minutos y reinicia el
   * contador. Si la cuenta ya está bloqueada no cambia nada (ni suma ni extiende) y devuelve undefined.
   * Devuelve los minutos de bloqueo resultantes (null si no quedó bloqueada).
   */
  async registrarIntentoFallido(
    id: string,
    maxIntentos: number,
    minutosBloqueo: number,
    { transaction }: OpcionesTx = {},
  ) {
    const max = sequelize.escape(maxIntentos);
    const minutos = sequelize.escape(minutosBloqueo);
    const [afectadas] = await Usuario.update(
      {
        // En el SET, intentos_fallidos es el valor anterior a la actualización.
        intentosFallidos: literal(`CASE WHEN intentos_fallidos + 1 >= ${max} THEN 0 ELSE intentos_fallidos + 1 END`),
        bloqueadoHasta: literal(
          `CASE WHEN intentos_fallidos + 1 >= ${max} THEN now() + make_interval(mins => ${minutos}) ELSE bloqueado_hasta END`,
        ),
      },
      {
        where: { id, [Op.or]: [{ bloqueadoHasta: null }, { bloqueadoHasta: { [Op.lte]: fn('now') } }] },
        transaction,
      },
    );
    if (afectadas === 0) return undefined;

    const fila = await Usuario.findOne({
      where: { id },
      attributes: [[MINUTOS_BLOQUEO, 'minutosBloqueo']],
      raw: true,
      transaction,
    });
    return fila as unknown as { minutosBloqueo: number | null };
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
      attributes: ['id', 'correo', 'correoVerificadoEn'],
      include: [{ model: Perfil, as: 'perfil', required: true, attributes: [...ATRIBUTOS_PERFIL] }],
      transaction,
    });
    if (!usuario?.perfil) return undefined;
    const { id, correo, correoVerificadoEn } = usuario.get({ plain: true });
    const p = usuario.perfil.get({ plain: true });
    return {
      id,
      correo,
      correoVerificadoEn,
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
    };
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
