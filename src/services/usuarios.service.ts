import { sequelize } from '../db/sequelize.js';
import { AppError, NoAutorizadoError } from '../errors/app-error.js';
import { auditoriaRepository } from '../repositories/auditoria.repository.js';
import { hogaresRepository } from '../repositories/hogares.repository.js';
import { invitacionesRepository } from '../repositories/invitaciones.repository.js';
import { miembrosRepository, type MembresiaDeUsuario } from '../repositories/miembros.repository.js';
import { sesionesRepository } from '../repositories/sesiones.repository.js';
import { usuariosRepository } from '../repositories/usuarios.repository.js';
import { ROL } from '../schemas/hogares.schema.js';
import type { ContextoPeticion } from '../utils/contexto-peticion.js';
import { comprobarContrasena } from './auth.service.js';
import { bloquearHogarOFallar, retirarEnTransaccion } from './hogares.service.js';

/** Hogares donde es PROPIETARIO y hay más miembros activos: debe transferir la propiedad antes (409). */
function exigirSinPropiedadesCompartidas(membresias: MembresiaDeUsuario[]) {
  const hogares = membresias
    .filter((m) => m.rolId === ROL.PROPIETARIO && m.miembrosActivos > 1)
    .map((m) => ({ id: m.hogarId, nombre: m.hogarNombre, miembrosActivos: m.miembrosActivos }));
  if (hogares.length > 0) {
    throw new AppError(
      'Eres el propietario de hogares con otros miembros. Transfiere la propiedad antes de eliminar tu cuenta',
      409,
      'DEBE_TRANSFERIR_PROPIEDAD',
      { hogares },
    );
  }
}

export const usuariosService = {
  /**
   * Elimina la cuenta (Ley 1581, D-50). Confirma la contraseña con las reglas de bloqueo del login y, en UNA
   * transacción: retira al usuario de sus hogares (los que quedan sin miembros pasan a estado -1), revoca
   * sus invitaciones y sesiones, desactiva dispositivos y tokens, borra su IP de la auditoría y anonimiza
   * usuario y perfil. Gastos, repartos y liquidaciones NO se tocan: los saldos de los demás no cambian.
   */
  async eliminarCuenta(usuarioId: string, contrasena: string, ctx: ContextoPeticion) {
    const credenciales = await usuariosRepository.buscarCredencialesPorId(usuarioId);
    if (!credenciales) throw new NoAutorizadoError();
    await comprobarContrasena(credenciales, contrasena, ctx, {
      motivo: 'CONTRASENA_INCORRECTA_ELIMINAR_CUENTA',
      mensajeError: 'Contraseña incorrecta',
    });

    // Respuesta rápida sin bloquear nada; se vuelve a comprobar dentro de la transacción.
    exigirSinPropiedadesCompartidas(await miembrosRepository.activasDeUsuario(usuarioId));

    await sequelize.transaction(async (transaction) => {
      if (!(await usuariosRepository.bloquear(usuarioId, transaction))) throw new NoAutorizadoError();

      // Bloquea sus hogares en orden de id (el mismo orden siempre evita bloqueos cruzados) y recalcula con
      // las filas ya bloqueadas: nadie puede unirse o salir entre la comprobación y el retiro.
      const previas = await miembrosRepository.activasDeUsuario(usuarioId, { transaction });
      const hogares = new Map();
      for (const m of previas) hogares.set(m.hogarId, await bloquearHogarOFallar(m.hogarId, transaction));
      const membresias = await miembrosRepository.activasDeUsuario(usuarioId, { transaction });
      exigirSinPropiedadesCompartidas(membresias);

      const retirados: string[] = [];
      const cerrados: string[] = [];
      for (const m of membresias) {
        if (m.miembrosActivos === 1) {
          // Único miembro (y por tanto propietario): se retira y el hogar queda inactivo.
          await miembrosRepository.retirar(m.hogarId, usuarioId, { transaction });
          await hogaresRepository.inactivar(m.hogarId, { transaction });
          cerrados.push(m.hogarId);
        } else {
          const hogar = hogares.get(m.hogarId) ?? (await bloquearHogarOFallar(m.hogarId, transaction));
          await retirarEnTransaccion(hogar, m, usuarioId, { accion: 'SALIR_HOGAR', actorId: usuarioId, ip: null }, transaction);
          retirados.push(m.hogarId);
        }
      }

      const invitacionesRevocadas = await invitacionesRepository.revocarDeInvitador(usuarioId, { transaction });
      const sesionesRevocadas = await sesionesRepository.cerrarYAnonimizarDeUsuario(usuarioId, { transaction });
      await usuariosRepository.inactivarDispositivosYTokens(usuarioId, { transaction });
      await auditoriaRepository.borrarIpDeUsuario(usuarioId, { transaction });
      await usuariosRepository.anonimizar(usuarioId, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'ELIMINAR_CUENTA',
          entidad: 'usuarios',
          entidadId: usuarioId,
          usuarioId,
          datos: { hogaresRetirados: retirados, hogaresCerrados: cerrados, invitacionesRevocadas, sesionesRevocadas },
          ip: null, // ya no se guardan datos personales de esta cuenta
        },
        { transaction },
      );
    });
  },

  /** Exportación de datos personales (Ley 1581, derecho de consulta). Sin hashes ni tokens. */
  async exportarDatos(usuarioId: string) {
    const [datos, membresias] = await Promise.all([
      usuariosRepository.datosPersonales(usuarioId),
      miembrosRepository.historialDeUsuario(usuarioId),
    ]);
    if (!datos) throw new NoAutorizadoError();
    return { generadoEn: new Date().toISOString(), ...datos, membresias };
  },
};
