import type { Transaction } from 'sequelize';
import { sequelize, esViolacionUnica } from '../db/sequelize.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ESTADO } from '../constants/estado.js';
import { AppError, NoAutorizadoError } from '../errors/app-error.js';
import { usuariosRepository, type UsuarioCredenciales } from '../repositories/usuarios.repository.js';
import { sesionesRepository, type SesionInfo } from '../repositories/sesiones.repository.js';
import { auditoriaRepository } from '../repositories/auditoria.repository.js';
import { hogaresRepository } from '../repositories/hogares.repository.js';
import type { LoginEntrada, RegistroEntrada, RestablecerContrasenaEntrada } from '../schemas/auth.schema.js';
import { codigosService, type ResultadoCodigo } from './codigos.service.js';
import { correoService } from './correo.service.js';
import type { ContextoPeticion } from '../utils/contexto-peticion.js';
import { hashearContrasena, simularVerificacion, verificarContrasena } from '../utils/contrasenas.js';
import { calcularExpiracionRefresh, firmarAccessToken, generarTokenAleatorio, hashToken } from '../utils/tokens.js';

const MAX_INTENTOS_FALLIDOS = 5;
const MINUTOS_BLOQUEO = 15;
const MENSAJE_CREDENCIALES = 'Correo o contraseña incorrectos';
const MENSAJE_SESION = 'Sesión inválida o expirada, inicia sesión de nuevo';
const MENSAJE_SESION_CERRADA = 'La sesión fue cerrada. Inicia sesión de nuevo';

/** Fechas en ISO 8601 UTC. expiraEn: del access (refrescar antes). refreshExpiraEn: pedir login de nuevo. */
export type Tokens = { accessToken: string; refreshToken: string; expiraEn: string; refreshExpiraEn: string };

/** Crea una sesión nueva y devuelve los tokens. El refresh solo viaja al cliente; en la base va su hash. */
async function abrirSesion(usuarioId: string, ctx: ContextoPeticion, transaction: Transaction) {
  const refreshToken = generarTokenAleatorio();
  const refreshExpiraEn = calcularExpiracionRefresh();
  const sesion = await sesionesRepository.crear(
    { usuarioId, tokenHash: hashToken(refreshToken), dispositivo: ctx.dispositivo, ip: ctx.ip, expiraEn: refreshExpiraEn },
    { transaction },
  );
  const access = firmarAccessToken(usuarioId);
  const tokens: Tokens = {
    accessToken: access.token,
    refreshToken,
    expiraEn: access.expiraEn.toISOString(),
    refreshExpiraEn: refreshExpiraEn.toISOString(),
  };
  return { sesionId: sesion.id, tokens };
}

function errorCuentaBloqueada(minutos: number) {
  const minutosRestantes = Math.max(1, minutos);
  return new AppError(
    `Cuenta bloqueada por intentos fallidos. Intenta de nuevo en ${minutosRestantes} minuto(s)`,
    423,
    'CUENTA_BLOQUEADA',
    { minutosRestantes },
  );
}

/** bloqueado_hasta = 'infinity': bloqueo sin fecha de fin (lo pone un administrador). */
function errorBloqueoIndefinido() {
  return new AppError('Tu cuenta está bloqueada. Contacta al soporte', 423, 'CUENTA_BLOQUEADA', { indefinido: true });
}

async function obtenerPerfilOFallar(usuarioId: string) {
  const perfil = await usuariosRepository.obtenerPerfil(usuarioId);
  if (!perfil) throw new NoAutorizadoError(MENSAJE_SESION);
  return perfil;
}

/**
 * Llega un refresh ya revocado:
 * - Revocado sin reemplazo (logout, logout-todo o revocación masiva): SESION_CERRADA, sin más efectos.
 * - Rotado dentro de REFRESH_GRACIA_SEG: la petición concurrente de la misma app, que ya recibió los
 *   tokens nuevos en la otra respuesta. TOKEN_YA_ROTADO, sin cerrar las demás sesiones.
 * - Rotado fuera de la gracia: posible robo. Se revocan todas las sesiones del usuario.
 */
async function rechazarTokenRevocado(sesion: SesionInfo, ctx: ContextoPeticion): Promise<never> {
  if (!sesion.reemplazadaPorId) {
    throw new AppError(MENSAJE_SESION_CERRADA, 401, 'SESION_CERRADA');
  }

  const segundos = Math.round(sesion.segundosDesdeRevocacion ?? Number.POSITIVE_INFINITY);
  const base = { entidad: 'sesiones', entidadId: sesion.id, usuarioId: sesion.usuarioId, ip: ctx.ip };

  if (segundos <= env.REFRESH_GRACIA_SEG) {
    await auditoriaRepository.registrar({ ...base, accion: 'REFRESH_CONCURRENTE', datos: { segundosDesdeRotacion: segundos } });
    throw new AppError(
      'Este refresh token ya fue renovado por otra petición. Usa los tokens más recientes',
      401,
      'TOKEN_YA_ROTADO',
    );
  }

  const revocadas = await sequelize.transaction(async (transaction) => {
    const n = await sesionesRepository.revocarTodasDeUsuario(sesion.usuarioId, { transaction });
    await auditoriaRepository.registrar(
      { ...base, accion: 'REUTILIZACION_TOKEN', datos: { sesionesRevocadas: n, segundosDesdeRotacion: segundos } },
      { transaction },
    );
    return n;
  });
  logger.warn({ usuarioId: sesion.usuarioId, sesionId: sesion.id, revocadas, segundos }, 'Refresh token reutilizado');
  throw new AppError(
    'Por seguridad se cerraron todas tus sesiones. Inicia sesión de nuevo',
    401,
    'REUTILIZACION_DETECTADA',
  );
}

/**
 * Confirma la contraseña de un usuario con las mismas reglas de bloqueo del login (lo usan el login y la
 * eliminación de cuenta):
 * - Bloqueada (bloqueado_hasta > now()): 423, sin verificar la contraseña ni sumar intentos.
 * - Incorrecta: suma un intento (FOR UPDATE); el intento que bloquea responde 423, los demás 401 con
 *   `mensajeError`. Se audita INICIO_FALLIDO con el `motivo` (y CUENTA_BLOQUEADA al bloquear).
 */
export async function comprobarContrasena(
  usuario: UsuarioCredenciales,
  contrasena: string,
  ctx: ContextoPeticion,
  { motivo, mensajeError }: { motivo: string; mensajeError: string },
) {
  if (usuario.bloqueoIndefinido) {
    await auditarInicioFallido('BLOQUEO_INDEFINIDO', usuario.id, ctx);
    throw errorBloqueoIndefinido();
  }
  if (usuario.minutosBloqueo !== null) {
    await auditarInicioFallido('CUENTA_BLOQUEADA', usuario.id, ctx);
    throw errorCuentaBloqueada(usuario.minutosBloqueo);
  }

  // Sin hash (solo cuentas eliminadas, que no llegan aquí) se trata como contraseña incorrecta.
  if (usuario.contrasenaHash && (await verificarContrasena(usuario.contrasenaHash, contrasena))) return;

  const intento = await sequelize.transaction(async (transaction) => {
    const r = await usuariosRepository.registrarIntentoFallido(usuario.id, MAX_INTENTOS_FALLIDOS, MINUTOS_BLOQUEO, {
      transaction,
    });
    await auditarInicioFallido(motivo, usuario.id, ctx, transaction);
    if (r?.minutosBloqueo != null) {
      await auditoriaRepository.registrar(
        {
          accion: 'CUENTA_BLOQUEADA',
          entidad: 'usuarios',
          entidadId: usuario.id,
          usuarioId: usuario.id,
          datos: { intentos: MAX_INTENTOS_FALLIDOS, minutos: MINUTOS_BLOQUEO },
          ip: ctx.ip,
        },
        { transaction },
      );
    }
    return r;
  });
  // El intento que bloquea la cuenta ya responde 423.
  if (intento?.minutosBloqueo != null) throw errorCuentaBloqueada(intento.minutosBloqueo);
  throw new NoAutorizadoError(mensajeError);
}

/** Error de un código de VERIFICACIÓN (autenticada: puede distinguir el motivo, D-52). */
function errorCodigoVerificacion(resultado: Exclude<ResultadoCodigo, 'OK'>) {
  if (resultado === 'VENCIDO') return new AppError('El código venció. Pide uno nuevo', 400, 'CODIGO_VENCIDO');
  if (resultado === 'AGOTADO') {
    return new AppError('Agotaste los intentos con este código. Pide uno nuevo', 400, 'CODIGO_AGOTADO');
  }
  return new AppError('El código no es correcto', 400, 'CODIGO_INVALIDO');
}

/** Recuperación (sin sesión): un solo error para todo, así no se revela si la cuenta existe (D-52). */
const errorCodigoRecuperacion = () =>
  new AppError('El código no es válido o venció. Solicita uno nuevo', 400, 'CODIGO_INVALIDO');

/** Emite un código (con el usuario bloqueado para respetar el límite por cuenta) y lo audita. */
function emitirCodigo(usuarioId: string, tipo: 'VERIFICAR_CORREO' | 'RECUPERAR_CONTRASENA', ctx: ContextoPeticion) {
  return sequelize.transaction(async (transaction) => {
    await usuariosRepository.bloquear(usuarioId, transaction);
    const codigo = await codigosService.emitir(usuarioId, tipo, transaction);
    await auditoriaRepository.registrar(
      { accion: 'ENVIAR_CODIGO', entidad: 'tokens_verificacion', usuarioId, datos: { tipo }, ip: ctx.ip },
      { transaction },
    );
    return codigo;
  });
}

/** Tarea que no debe demorar ni cambiar la respuesta (p. ej. el correo de recuperación): sus errores van al log. */
function enSegundoPlano(descripcion: string, tarea: () => Promise<void>) {
  void tarea().catch((err: unknown) => {
    if (err instanceof AppError && err.statusCode === 429) {
      logger.info({ codigo: err.codigo }, `${descripcion}: límite de códigos por cuenta`);
    } else {
      logger.error({ err }, `${descripcion}: falló`);
    }
  });
}

/** Audita un inicio fallido. No guarda el correo intentado ni la contraseña. */
function auditarInicioFallido(motivo: string, usuarioId: string | null, ctx: ContextoPeticion, transaction?: Transaction) {
  return auditoriaRepository.registrar(
    { accion: 'INICIO_FALLIDO', entidad: 'usuarios', entidadId: usuarioId, usuarioId, datos: { motivo }, ip: ctx.ip },
    { transaction },
  );
}

export const authService = {
  async registrar(datos: RegistroEntrada, ctx: ContextoPeticion) {
    if (await usuariosRepository.buscarCredencialesPorCorreo(datos.correo)) {
      throw new AppError('Ya existe una cuenta con ese correo', 409, 'CORREO_REGISTRADO');
    }

    // El hash es lento a propósito: se calcula antes de abrir la transacción para no retener la conexión.
    const contrasenaHash = await hashearContrasena(datos.contrasena);

    let resultado: { usuarioId: string; tokens: Tokens };
    try {
      resultado = await sequelize.transaction(async (transaction) => {
        // Nace activo (estado 1) y sin verificar (correo_verificado_en NULL); la verificación queda pendiente.
        const usuario = await usuariosRepository.crear(
          { correo: datos.correo, contrasenaHash, politicaDatosVersion: env.POLITICA_DATOS_VERSION },
          { transaction },
        );
        await usuariosRepository.crearPerfil(
          { usuarioId: usuario.id, nombres: datos.nombres, apellidos: datos.apellidos },
          { transaction },
        );
        const { tokens } = await abrirSesion(usuario.id, ctx, transaction);
        await auditoriaRepository.registrar(
          { accion: 'REGISTRO', entidad: 'usuarios', entidadId: usuario.id, usuarioId: usuario.id, ip: ctx.ip },
          { transaction },
        );
        return { usuarioId: usuario.id, tokens };
      });
    } catch (error) {
      // Registro simultáneo con el mismo correo, o correo de una cuenta eliminada (el UNIQUE es global).
      if (esViolacionUnica(error)) throw new AppError('Ya existe una cuenta con ese correo', 409, 'CORREO_REGISTRADO');
      throw error;
    }

    const perfil = await obtenerPerfilOFallar(resultado.usuarioId);
    // Código de verificación: si el envío falla, el registro sigue (se puede reenviar).
    try {
      const codigo = await emitirCodigo(resultado.usuarioId, 'VERIFICAR_CORREO', ctx);
      await correoService.enviarCodigoVerificacion(perfil.correo, perfil.nombres, codigo);
    } catch (err) {
      logger.error({ err, usuarioId: resultado.usuarioId }, 'No se pudo enviar el código de verificación del registro');
    }
    return { ...resultado.tokens, perfil };
  },

  /** Verifica el correo con el código (D-52). Ya verificado → 409. Devuelve el perfil actualizado. */
  async verificarCorreo(usuarioId: string, codigo: string, ctx: ContextoPeticion) {
    const perfil = await obtenerPerfilOFallar(usuarioId);
    if (perfil.correoVerificado) throw new AppError('Tu correo ya está verificado', 409, 'CORREO_YA_VERIFICADO');

    // La transacción se confirma también si el código falla: el intento debe quedar contado.
    const resultado = await sequelize.transaction(async (transaction) => {
      const r = await codigosService.verificar(usuarioId, 'VERIFICAR_CORREO', codigo, transaction);
      if (r === 'OK') await usuariosRepository.marcarCorreoVerificado(usuarioId, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: r === 'OK' ? 'VERIFICAR_CORREO' : 'CODIGO_FALLIDO',
          entidad: 'usuarios',
          entidadId: usuarioId,
          usuarioId,
          datos: r === 'OK' ? null : { tipo: 'VERIFICAR_CORREO', resultado: r },
          ip: ctx.ip,
        },
        { transaction },
      );
      return r;
    });
    if (resultado !== 'OK') throw errorCodigoVerificacion(resultado);
    return { perfil: await obtenerPerfilOFallar(usuarioId) };
  },

  /** Código de verificación nuevo (invalida el anterior). Límite por cuenta → 429. */
  async reenviarVerificacion(usuarioId: string, ctx: ContextoPeticion) {
    const perfil = await obtenerPerfilOFallar(usuarioId);
    if (perfil.correoVerificado) throw new AppError('Tu correo ya está verificado', 409, 'CORREO_YA_VERIFICADO');
    const codigo = await emitirCodigo(usuarioId, 'VERIFICAR_CORREO', ctx);
    try {
      await correoService.enviarCodigoVerificacion(perfil.correo, perfil.nombres, codigo);
    } catch (err) {
      logger.error({ err, usuarioId }, 'No se pudo enviar el código de verificación');
      throw new AppError('No pudimos enviar el correo. Intenta de nuevo en un momento', 503, 'CORREO_NO_ENVIADO');
    }
    return { mensaje: `Te enviamos un código a ${perfil.correo}` };
  },

  /**
   * Olvidé mi contraseña: la respuesta es SIEMPRE la misma y no espera nada (D-52). Buscar la cuenta,
   * emitir el código y enviarlo ocurre en segundo plano, así ni el contenido ni el tiempo de la respuesta
   * revelan si el correo existe. Sin cuenta, con bloqueo indefinido o pasado el límite por cuenta, no se envía.
   */
  olvideContrasena(correo: string, ctx: ContextoPeticion) {
    enSegundoPlano('Recuperación de contraseña', async () => {
      const usuario = await usuariosRepository.buscarCredencialesPorCorreo(correo);
      if (!usuario || usuario.bloqueoIndefinido) return;
      const perfil = await obtenerPerfilOFallar(usuario.id);
      const codigo = await emitirCodigo(usuario.id, 'RECUPERAR_CONTRASENA', ctx);
      await correoService.enviarCodigoRecuperacion(perfil.correo, perfil.nombres, codigo);
    });
    return { mensaje: 'Si el correo corresponde a una cuenta, te enviamos un código para restablecer la contraseña' };
  },

  /**
   * Restablece la contraseña con el código (D-52). En una transacción: marca el código usado, guarda el
   * hash nuevo, reinicia intentos y quita el bloqueo temporal, verifica el correo si no lo estaba (recibir
   * el código lo prueba) y revoca TODAS las sesiones. Cualquier fallo → 400 CODIGO_INVALIDO genérico.
   */
  async restablecerContrasena(datos: RestablecerContrasenaEntrada, ctx: ContextoPeticion) {
    const usuario = await usuariosRepository.buscarCredencialesPorCorreo(datos.correo);
    if (!usuario || usuario.bloqueoIndefinido) throw errorCodigoRecuperacion();

    // El hash es lento a propósito: se calcula antes de abrir la transacción (como en el registro).
    const contrasenaHash = await hashearContrasena(datos.contrasenaNueva);

    const resultado = await sequelize.transaction(async (transaction) => {
      const r = await codigosService.verificar(usuario.id, 'RECUPERAR_CONTRASENA', datos.codigo, transaction);
      if (r !== 'OK') {
        await auditoriaRepository.registrar(
          {
            accion: 'CODIGO_FALLIDO',
            entidad: 'usuarios',
            entidadId: usuario.id,
            usuarioId: usuario.id,
            datos: { tipo: 'RECUPERAR_CONTRASENA', resultado: r },
            ip: ctx.ip,
          },
          { transaction },
        );
        return r;
      }
      await usuariosRepository.cambiarContrasena(usuario.id, contrasenaHash, { transaction });
      await usuariosRepository.marcarCorreoVerificado(usuario.id, { transaction });
      const sesionesRevocadas = await sesionesRepository.revocarTodasDeUsuario(usuario.id, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'RESTABLECER_CONTRASENA',
          entidad: 'usuarios',
          entidadId: usuario.id,
          usuarioId: usuario.id,
          datos: { sesionesRevocadas },
          ip: ctx.ip,
        },
        { transaction },
      );
      return r;
    });
    if (resultado !== 'OK') throw errorCodigoRecuperacion();
    return { mensaje: 'Contraseña actualizada. Inicia sesión con tu nueva contraseña' };
  },

  async iniciarSesion(datos: LoginEntrada, ctx: ContextoPeticion) {
    // Un usuario con estado -1 (eliminado) no se encuentra: recibe el mismo 401 genérico.
    const usuario = await usuariosRepository.buscarCredencialesPorCorreo(datos.correo);

    if (!usuario) {
      await simularVerificacion(datos.contrasena); // mismo tiempo de respuesta que con un correo real
      await auditarInicioFallido('CORREO_NO_EXISTE', null, ctx);
      throw new NoAutorizadoError(MENSAJE_CREDENCIALES);
    }

    // Bloqueada: no se verifica la contraseña, no suma intentos ni extiende el bloqueo (comprobarContrasena).
    await comprobarContrasena(usuario, datos.contrasena, ctx, {
      motivo: 'CONTRASENA_INCORRECTA',
      mensajeError: MENSAJE_CREDENCIALES,
    });

    const tokens = await sequelize.transaction(async (transaction) => {
      await usuariosRepository.registrarAccesoExitoso(usuario.id, { transaction });
      const { sesionId, tokens } = await abrirSesion(usuario.id, ctx, transaction);
      await auditoriaRepository.registrar(
        { accion: 'INICIAR_SESION', entidad: 'sesiones', entidadId: sesionId, usuarioId: usuario.id, ip: ctx.ip },
        { transaction },
      );
      return tokens;
    });

    return { ...tokens, perfil: await obtenerPerfilOFallar(usuario.id) };
  },

  async refrescar(refreshToken: string, ctx: ContextoPeticion): Promise<Tokens> {
    const sesion = await sesionesRepository.buscarPorHash(hashToken(refreshToken));
    if (!sesion) throw new NoAutorizadoError(MENSAJE_SESION);

    if (sesion.revocadaEn) return rechazarTokenRevocado(sesion, ctx);

    if (sesion.expirada) throw new NoAutorizadoError(MENSAJE_SESION);

    // Usuario eliminado (estado -1) o con bloqueo indefinido: se cierra la sesión.
    // El bloqueo temporal por intentos NO afecta a las sesiones ya abiertas.
    const acceso = await usuariosRepository.estadoAcceso(sesion.usuarioId);
    if (!acceso || acceso.estado !== ESTADO.ACTIVO || acceso.bloqueoIndefinido) {
      await sesionesRepository.revocarSiVigente(sesion.id);
      throw new AppError(MENSAJE_SESION_CERRADA, 401, 'SESION_CERRADA');
    }

    // Rotación atómica: solo la petición cuyo UPDATE revoca la fila crea la sesión nueva.
    const tokens = await sequelize.transaction(async (transaction) => {
      if (!(await sesionesRepository.revocarSiVigente(sesion.id, { transaction }))) return null;
      const nueva = await abrirSesion(sesion.usuarioId, ctx, transaction);
      await sesionesRepository.marcarReemplazo(sesion.id, nueva.sesionId, { transaction });
      return nueva.tokens;
    });
    if (tokens) return tokens;

    // Otra petición ganó la carrera (ya hizo COMMIT): se relee cómo quedó la sesión y se aplica la regla.
    const actual = await sesionesRepository.buscarPorId(sesion.id);
    if (!actual?.revocadaEn) throw new NoAutorizadoError(MENSAJE_SESION);
    return rechazarTokenRevocado(actual, ctx);
  },

  /** Idempotente: si el token no existe o ya estaba revocado, no hace nada. */
  async cerrarSesion(refreshToken: string, ctx: ContextoPeticion) {
    const sesion = await sesionesRepository.buscarPorHash(hashToken(refreshToken));
    if (!sesion) return;

    await sequelize.transaction(async (transaction) => {
      if (!(await sesionesRepository.revocarSiVigente(sesion.id, { transaction }))) return;
      await auditoriaRepository.registrar(
        { accion: 'CERRAR_SESION', entidad: 'sesiones', entidadId: sesion.id, usuarioId: sesion.usuarioId, ip: ctx.ip },
        { transaction },
      );
    });
  },

  /**
   * Revoca todas las sesiones (refresh) del usuario. Los access tokens ya emitidos siguen valiendo
   * hasta que expiren (máximo JWT_ACCESS_EXPIRES).
   */
  async cerrarTodasLasSesiones(usuarioId: string, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      const n = await sesionesRepository.revocarTodasDeUsuario(usuarioId, { transaction });
      await auditoriaRepository.registrar(
        { accion: 'CERRAR_TODAS_SESIONES', entidad: 'sesiones', usuarioId, datos: { sesionesRevocadas: n }, ip: ctx.ip },
        { transaction },
      );
    });
  },

  async obtenerUsuarioActual(usuarioId: string) {
    const [perfil, hogares] = await Promise.all([
      obtenerPerfilOFallar(usuarioId),
      hogaresRepository.listarDeUsuario(usuarioId),
    ]);
    return { perfil, hogares };
  },
};
