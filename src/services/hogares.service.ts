import type { Transaction } from 'sequelize';
import { sequelize, esViolacionUnica } from '../db/sequelize.js';
import { env } from '../config/env.js';
import { ESTADO } from '../constants/estado.js';
import { AppError, NoEncontradoError, ProhibidoError } from '../errors/app-error.js';
import { hogaresRepository, type HogarDatos } from '../repositories/hogares.repository.js';
import { miembrosRepository, type Membresia } from '../repositories/miembros.repository.js';
import { invitacionesRepository } from '../repositories/invitaciones.repository.js';
import { categoriasRepository, type TipoCategoria } from '../repositories/categorias.repository.js';
import { usuariosRepository } from '../repositories/usuarios.repository.js';
import { auditoriaRepository } from '../repositories/auditoria.repository.js';
import {
  ROL,
  type CrearHogarEntrada,
  type CrearInvitacionEntrada,
  type EditarHogarEntrada,
  type EditarMiembroEntrada,
} from '../schemas/hogares.schema.js';
import { generarCodigoInvitacion } from '../utils/codigos.js';
import type { ContextoPeticion } from '../utils/contexto-peticion.js';

const TOTAL_BPS = 10000;
const DIAS_VIGENCIA_INVITACION = 7;
const INTENTOS_CODIGO_UNICO = 5;
const MAX_INVITACIONES_VIGENTES = 20;

/** Categorías con que nace todo hogar (docs/modelo-datos.md). */
const CATEGORIAS_POR_DEFECTO: { nombre: string; tipo: TipoCategoria }[] = [
  { nombre: 'Luz', tipo: 'SERVICIO' },
  { nombre: 'Agua', tipo: 'SERVICIO' },
  { nombre: 'Gas', tipo: 'SERVICIO' },
  { nombre: 'Administración', tipo: 'SERVICIO' },
  { nombre: 'Internet', tipo: 'SERVICIO' },
  { nombre: 'Mercado', tipo: 'MERCADO' },
  { nombre: 'Otros', tipo: 'OTRO' },
];

async function bloquearOFallar(hogarId: string, transaction: Transaction): Promise<HogarDatos> {
  const hogar = await hogaresRepository.bloquear(hogarId, transaction);
  if (!hogar) throw new NoEncontradoError('Hogar');
  return hogar;
}

/**
 * Invitaciones que el actor puede ver o revocar: PROPIETARIO y ADMINISTRADOR, todas; un MIEMBRO, solo las
 * suyas. Así nadie obtiene el código de un rol mayor que el que puede otorgar.
 * Devuelve el filtro `invitadoPorId` a aplicar (undefined = sin filtro).
 */
async function alcanceInvitaciones(hogarId: string, actorId: string, transaction?: Transaction) {
  const actor = await miembrosRepository.buscarVigente(hogarId, actorId, { transaction });
  if (!actor) throw new ProhibidoError();
  return actor.rolId === ROL.PROPIETARIO || actor.rolId === ROL.ADMINISTRADOR ? undefined : actorId;
}

/**
 * Tras quitar a un miembro, deja los porcentajes sumando 10000: en IGUAL recalcula partes iguales;
 * en PERSONALIZADO la parte del que sale pasa al PROPIETARIO.
 */
async function redistribuirTrasRetiro(hogar: HogarDatos, porcentajeLiberado: number, transaction: Transaction) {
  if (hogar.modoReparto === 'IGUAL') {
    await miembrosRepository.recalcularPartesIguales(hogar.id, { transaction });
  } else if (porcentajeLiberado > 0) {
    await miembrosRepository.ajustarPropietario(hogar.id, porcentajeLiberado, { transaction });
  }
}

/**
 * Retira a un miembro que NO es el propietario, dentro de una transacción que ya tiene el hogar bloqueado:
 * estado -1 + fecha_retiro, porcentajes redistribuidos (siguen sumando 10000), hogar predeterminado
 * reemplazado y auditoría. Lo usan "retirar miembro", "salir" y la eliminación de cuenta.
 */
export async function retirarEnTransaccion(
  hogar: HogarDatos,
  miembro: Membresia,
  usuarioId: string,
  auditoria: { accion: string; actorId: string; ip: string | null },
  transaction: Transaction,
) {
  // El porcentaje que libera se leyó con el hogar bloqueado: no pudo cambiar entre medio.
  await miembrosRepository.retirar(hogar.id, usuarioId, { transaction });
  await redistribuirTrasRetiro(hogar, miembro.porcentajeBps, transaction);
  await usuariosRepository.reemplazarHogarPredeterminado(usuarioId, hogar.id, { transaction });
  await auditoriaRepository.registrar(
    {
      accion: auditoria.accion,
      entidad: 'miembros_hogar',
      entidadId: miembro.id,
      hogarId: hogar.id,
      usuarioId: auditoria.actorId,
      datos: { usuarioId },
      ip: auditoria.ip,
    },
    { transaction },
  );
}

/** Bloquea el hogar (FOR UPDATE) y lo devuelve; 404 si no existe o está inactivo. */
export { bloquearOFallar as bloquearHogarOFallar };

/** Retiro común a "retirar miembro" (lo hace un administrador) y "salir" (lo hace el propio miembro). */
async function retirarMiembro(
  hogarId: string,
  usuarioId: string,
  actorId: string,
  accion: 'RETIRAR_MIEMBRO' | 'SALIR_HOGAR',
  ctx: ContextoPeticion,
) {
  await sequelize.transaction(async (transaction) => {
    const hogar = await bloquearOFallar(hogarId, transaction);
    const miembro = await miembrosRepository.buscarVigente(hogarId, usuarioId, { transaction });
    if (!miembro) throw new NoEncontradoError('Miembro');
    if (miembro.rolId === ROL.PROPIETARIO) {
      throw new ProhibidoError(
        accion === 'SALIR_HOGAR' ? 'El propietario no puede salir del hogar' : 'No se puede retirar al propietario',
      );
    }
    await retirarEnTransaccion(hogar, miembro, usuarioId, { accion, actorId, ip: ctx.ip }, transaction);
  });
}

export const hogaresService = {
  async crear(usuarioId: string, datos: CrearHogarEntrada, ctx: ContextoPeticion) {
    const hogarId = await sequelize.transaction(async (transaction) => {
      // Cupo de hogares propios. El bloqueo del usuario evita que dos creaciones simultáneas lo superen.
      await usuariosRepository.bloquear(usuarioId, transaction);
      const propios = await miembrosRepository.contarHogaresPropios(usuarioId, { transaction });
      if (propios >= env.MAX_HOGARES_PROPIOS) {
        throw new AppError(
          `Alcanzaste el máximo de ${env.MAX_HOGARES_PROPIOS} hogares propios`,
          409,
          'LIMITE_HOGARES',
          { maximo: env.MAX_HOGARES_PROPIOS },
        );
      }

      const hogar = await hogaresRepository.crear({ ...datos, creadoPorId: usuarioId }, { transaction });
      // Único miembro por ahora: el propietario con el 100 %.
      await miembrosRepository.agregar(
        { hogarId: hogar.id, usuarioId, rolId: ROL.PROPIETARIO, porcentajeBps: TOTAL_BPS },
        { transaction },
      );
      await categoriasRepository.crearVarias(hogar.id, CATEGORIAS_POR_DEFECTO, { transaction });
      await usuariosRepository.asignarHogarPredeterminadoSiVacio(usuarioId, hogar.id, { transaction });
      await auditoriaRepository.registrar(
        { accion: 'CREAR_HOGAR', entidad: 'hogares', entidadId: hogar.id, hogarId: hogar.id, usuarioId, datos: { ...datos }, ip: ctx.ip },
        { transaction },
      );
      return hogar.id;
    });
    return hogaresService.obtenerDetalle(hogarId);
  },

  listarDeUsuario(usuarioId: string) {
    return hogaresRepository.listarDeUsuario(usuarioId);
  },

  async obtenerDetalle(hogarId: string) {
    const hogar = await hogaresRepository.obtener(hogarId);
    if (!hogar) throw new NoEncontradoError('Hogar');
    return { ...hogar, miembros: await miembrosRepository.listarVigentes(hogarId) };
  },

  async editar(hogarId: string, usuarioId: string, cambios: EditarHogarEntrada, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      const antes = await bloquearOFallar(hogarId, transaction);
      await hogaresRepository.actualizar(hogarId, cambios, { transaction });
      // Al pasar a IGUAL se reparte en partes iguales; al pasar a PERSONALIZADO se conservan los porcentajes.
      if (cambios.modoReparto === 'IGUAL' && antes.modoReparto !== 'IGUAL') {
        await miembrosRepository.recalcularPartesIguales(hogarId, { transaction });
      }
      await auditoriaRepository.registrar(
        {
          accion: 'EDITAR_HOGAR',
          entidad: 'hogares',
          entidadId: hogarId,
          hogarId,
          usuarioId,
          datos: { antes: { nombre: antes.nombre, modoReparto: antes.modoReparto }, cambios },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
    return hogaresService.obtenerDetalle(hogarId);
  },

  async crearInvitacion(hogarId: string, invitadorId: string, datos: CrearInvitacionEntrada, ctx: ContextoPeticion) {
    const invitador = await miembrosRepository.buscarVigente(hogarId, invitadorId);
    if (!invitador) throw new ProhibidoError();
    if (invitador.rolId === ROL.MIEMBRO && datos.rolId !== ROL.MIEMBRO && datos.rolId !== ROL.LECTOR) {
      throw new ProhibidoError('Como miembro solo puedes invitar con rol MIEMBRO o LECTOR');
    }
    // Hogar inactivo: 404 (fn_tiene_permiso no revisa el estado del hogar).
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');

    const correo = datos.correo ?? null;
    if (correo) {
      const invitadoId = await usuariosRepository.buscarIdPorCorreo(correo);
      if (invitadoId && (await miembrosRepository.buscarVigente(hogarId, invitadoId))) {
        throw new AppError('Esa persona ya es miembro del hogar', 409, 'YA_ES_MIEMBRO');
      }
    }

    // El código es único en toda la tabla: ante una colisión (muy improbable) se genera otro.
    for (let intento = 1; ; intento++) {
      try {
        const invitacionId = await sequelize.transaction(async (transaction) => {
          // Bloqueo del hogar: el cupo de invitaciones vigentes no se supera con peticiones simultáneas,
          // y si el hogar se inactivó entre medio, 404.
          await bloquearOFallar(hogarId, transaction);
          if ((await invitacionesRepository.contarVigentes(hogarId, { transaction })) >= MAX_INVITACIONES_VIGENTES) {
            throw new AppError(
              `El hogar ya tiene ${MAX_INVITACIONES_VIGENTES} invitaciones vigentes. Revoca alguna antes de crear otra`,
              409,
              'LIMITE_INVITACIONES',
              { maximo: MAX_INVITACIONES_VIGENTES },
            );
          }
          const inv = await invitacionesRepository.crear(
            {
              hogarId,
              codigo: generarCodigoInvitacion(),
              correo,
              rolId: datos.rolId,
              invitadoPorId: invitadorId,
              diasVigencia: DIAS_VIGENCIA_INVITACION,
            },
            { transaction },
          );
          await auditoriaRepository.registrar(
            {
              accion: 'CREAR_INVITACION',
              entidad: 'invitaciones_hogar',
              entidadId: inv.id,
              hogarId,
              usuarioId: invitadorId,
              datos: { rolId: datos.rolId, conCorreo: correo !== null },
              ip: ctx.ip,
            },
            { transaction },
          );
          return inv.id;
        });
        return (await invitacionesRepository.obtener(hogarId, invitacionId))!;
      } catch (error) {
        if (!esViolacionUnica(error, 'invitaciones_hogar_codigo_key') || intento >= INTENTOS_CODIGO_UNICO) throw error;
      }
    }
  },

  async listarInvitaciones(hogarId: string, usuarioId: string) {
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');
    const invitadoPorId = await alcanceInvitaciones(hogarId, usuarioId);
    return invitacionesRepository.listarVigentes(hogarId, { invitadoPorId });
  },

  async revocarInvitacion(hogarId: string, invitacionId: string, usuarioId: string, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      const invitadoPorId = await alcanceInvitaciones(hogarId, usuarioId, transaction);
      // Una invitación ajena que un MIEMBRO no puede revocar responde igual que una inexistente (no la revela).
      if (!(await invitacionesRepository.revocar(hogarId, invitacionId, { invitadoPorId, transaction }))) {
        throw new AppError('Invitación no encontrada o ya no está vigente', 404, 'INVITACION_NO_VIGENTE');
      }
      await auditoriaRepository.registrar(
        { accion: 'REVOCAR_INVITACION', entidad: 'invitaciones_hogar', entidadId: invitacionId, hogarId, usuarioId, ip: ctx.ip },
        { transaction },
      );
    });
  },

  async unirse(usuarioId: string, codigo: string, ctx: ContextoPeticion) {
    const correoUsuario = await usuariosRepository.obtenerCorreo(usuarioId);

    const hogarId = await sequelize.transaction(async (transaction) => {
      // FOR UPDATE: si otra persona usa el mismo código a la vez, espera aquí y luego la ve aceptada.
      const inv = await invitacionesRepository.buscarPorCodigoParaAceptar(codigo, transaction);
      if (!inv || inv.revocada) {
        throw new AppError('El código de invitación no es válido', 404, 'INVITACION_INVALIDA');
      }
      if (inv.aceptada) throw new AppError('Esta invitación ya fue usada', 409, 'INVITACION_USADA');
      if (inv.vencida) throw new AppError('Esta invitación ya venció. Pide una nueva', 410, 'INVITACION_VENCIDA');
      if (inv.correo && inv.correo !== correoUsuario) {
        throw new AppError('Esta invitación es para otro correo', 403, 'INVITACION_DE_OTRO_CORREO');
      }

      // Hogar inactivo (estado -1): la invitación deja de servir.
      const hogar = await hogaresRepository.bloquear(inv.hogarId, transaction);
      if (!hogar) throw new AppError('El código de invitación no es válido', 404, 'INVITACION_INVALIDA');
      const membresia = await miembrosRepository.buscar(hogar.id, usuarioId, { transaction });
      if (membresia?.estado === ESTADO.ACTIVO) {
        throw new AppError('Ya eres miembro de este hogar', 409, 'YA_ES_MIEMBRO');
      }

      // Cupo de membresías activas. El bloqueo del usuario evita superarlo con uniones simultáneas.
      await usuariosRepository.bloquear(usuarioId, transaction);
      if ((await miembrosRepository.contarMembresias(usuarioId, { transaction })) >= env.MAX_MEMBRESIAS_POR_USUARIO) {
        throw new AppError(
          `Alcanzaste el máximo de ${env.MAX_MEMBRESIAS_POR_USUARIO} hogares de los que puedes ser miembro`,
          409,
          'LIMITE_MEMBRESIAS',
          { maximo: env.MAX_MEMBRESIAS_POR_USUARIO },
        );
      }

      // En IGUAL el porcentaje se recalcula enseguida; en PERSONALIZADO entra con 0 hasta que se le asigne.
      const nuevo = { hogarId: hogar.id, usuarioId, rolId: inv.rolId, porcentajeBps: 0 };
      if (membresia) await miembrosRepository.reactivar(nuevo, { transaction });
      else await miembrosRepository.agregar(nuevo, { transaction });

      await invitacionesRepository.marcarAceptada(inv.id, usuarioId, { transaction });
      if (hogar.modoReparto === 'IGUAL') await miembrosRepository.recalcularPartesIguales(hogar.id, { transaction });
      await usuariosRepository.asignarHogarPredeterminadoSiVacio(usuarioId, hogar.id, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'UNIRSE_HOGAR',
          entidad: 'invitaciones_hogar',
          entidadId: inv.id,
          hogarId: hogar.id,
          usuarioId,
          datos: { rolId: inv.rolId, reingreso: Boolean(membresia) },
          ip: ctx.ip,
        },
        { transaction },
      );
      return hogar.id;
    });

    return hogaresService.obtenerDetalle(hogarId);
  },

  async editarMiembro(
    hogarId: string,
    usuarioId: string,
    actorId: string,
    cambios: EditarMiembroEntrada,
    ctx: ContextoPeticion,
  ) {
    await sequelize.transaction(async (transaction) => {
      const hogar = await bloquearOFallar(hogarId, transaction);
      const miembro = await miembrosRepository.buscarVigente(hogarId, usuarioId, { transaction });
      if (!miembro) throw new NoEncontradoError('Miembro');
      if (miembro.rolId === ROL.PROPIETARIO) throw new ProhibidoError('No se puede modificar al propietario');

      let ajustePropietarioBps = 0;
      if (cambios.porcentajeBps !== undefined) {
        if (hogar.modoReparto === 'IGUAL') {
          throw new AppError(
            'El hogar reparte en partes iguales. Cambia el modo a PERSONALIZADO para asignar porcentajes',
            409,
            'MODO_REPARTO_IGUAL',
          );
        }
        // El propietario absorbe la diferencia para que el total siga en 10000.
        ajustePropietarioBps = miembro.porcentajeBps - cambios.porcentajeBps;
      }

      await miembrosRepository.actualizar(hogarId, usuarioId, cambios, { transaction });

      if (ajustePropietarioBps !== 0) {
        const ajustado = await miembrosRepository.ajustarPropietario(hogarId, ajustePropietarioBps, { transaction });
        if (!ajustado) {
          throw new AppError(
            'El porcentaje no cabe: el propietario quedaría por debajo de 0 %. Baja primero el de otro miembro',
            400,
            'PORCENTAJES_INVALIDOS',
          );
        }
      }

      // Validación final dentro de la transacción: si no suma 10000, el throw hace ROLLBACK.
      if (hogar.modoReparto === 'PERSONALIZADO') {
        const suma = await miembrosRepository.sumarPorcentajes(hogarId, { transaction });
        if (suma !== TOTAL_BPS) {
          throw new AppError('Los porcentajes de los miembros deben sumar 100 %', 400, 'PORCENTAJES_INVALIDOS', {
            sumaBps: suma,
          });
        }
      }

      await auditoriaRepository.registrar(
        {
          accion: 'EDITAR_MIEMBRO',
          entidad: 'miembros_hogar',
          entidadId: miembro.id,
          hogarId,
          usuarioId: actorId,
          datos: {
            usuarioId,
            antes: { rolId: miembro.rolId, porcentajeBps: miembro.porcentajeBps },
            cambios,
            ...(ajustePropietarioBps !== 0 && { ajustePropietarioBps }),
          },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
    return hogaresService.obtenerDetalle(hogarId);
  },

  retirarMiembro(hogarId: string, usuarioId: string, actorId: string, ctx: ContextoPeticion) {
    return retirarMiembro(hogarId, usuarioId, actorId, 'RETIRAR_MIEMBRO', ctx);
  },

  salir(hogarId: string, usuarioId: string, ctx: ContextoPeticion) {
    return retirarMiembro(hogarId, usuarioId, usuarioId, 'SALIR_HOGAR', ctx);
  },

  /**
   * Solo el PROPIETARIO transfiere la propiedad a otro miembro activo. En una transacción con el hogar
   * bloqueado: el actual pasa a ADMINISTRADOR y luego el nuevo a PROPIETARIO (en ese orden, por el índice
   * de "un solo propietario activo"). Los porcentajes no cambian (D-50).
   */
  async transferirPropiedad(hogarId: string, actorId: string, nuevoPropietarioId: string, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      await bloquearOFallar(hogarId, transaction);
      const actor = await miembrosRepository.buscarVigente(hogarId, actorId, { transaction });
      if (actor?.rolId !== ROL.PROPIETARIO) throw new ProhibidoError('Solo el propietario puede transferir la propiedad');
      if (nuevoPropietarioId === actorId) {
        throw new AppError('Ya eres el propietario del hogar', 400, 'MIEMBRO_INVALIDO');
      }
      const nuevo = await miembrosRepository.buscarVigente(hogarId, nuevoPropietarioId, { transaction });
      if (!nuevo) throw new AppError('El nuevo propietario debe ser un miembro activo del hogar', 400, 'MIEMBRO_INVALIDO');

      await miembrosRepository.actualizar(hogarId, actorId, { rolId: ROL.ADMINISTRADOR }, { transaction });
      await miembrosRepository.actualizar(hogarId, nuevoPropietarioId, { rolId: ROL.PROPIETARIO }, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'TRANSFERIR_PROPIEDAD',
          entidad: 'miembros_hogar',
          entidadId: nuevo.id,
          hogarId,
          usuarioId: actorId,
          datos: { anteriorPropietarioId: actorId, nuevoPropietarioId, rolAnteriorDelNuevo: nuevo.rolId },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
    return hogaresService.obtenerDetalle(hogarId);
  },
};
