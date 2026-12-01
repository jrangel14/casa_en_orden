import type { Transaction } from 'sequelize';
import { sequelize } from '../db/sequelize.js';
import { env } from '../config/env.js';
import { AppError, NoEncontradoError } from '../errors/app-error.js';
import { hogaresRepository } from '../repositories/hogares.repository.js';
import { categoriasRepository } from '../repositories/categorias.repository.js';
import { serviciosRepository } from '../repositories/servicios.repository.js';
import { gastosRepository, type PagoDeServicio } from '../repositories/gastos.repository.js';
import { usuariosRepository } from '../repositories/usuarios.repository.js';
import { auditoriaRepository } from '../repositories/auditoria.repository.js';
import type { CrearServicioEntrada, EditarServicioEntrada } from '../schemas/servicios.schema.js';
import type { ContextoPeticion } from '../utils/contexto-peticion.js';
import {
  diasEntre,
  fechaVencimiento,
  hoyEnZona,
  parsearPeriodo,
  periodoDeFecha,
  primerDiaDelPeriodo,
  zonaValida,
} from '../utils/fechas.js';

async function bloquearHogar(hogarId: string, transaction: Transaction) {
  if (!(await hogaresRepository.bloquear(hogarId, transaction))) throw new NoEncontradoError('Hogar');
}

/** La categoría debe ser del hogar, estar activa y ser de tipo SERVICIO. */
async function validarCategoria(hogarId: string, categoriaId: string, transaction: Transaction) {
  const categoria = await categoriasRepository.obtenerActiva(hogarId, categoriaId, { transaction });
  if (!categoria) {
    throw new AppError('La categoría no existe en este hogar o está inactiva', 400, 'CATEGORIA_INVALIDA');
  }
  if (categoria.tipo !== 'SERVICIO') {
    throw new AppError(
      `Un servicio recurrente solo puede usar categorías de tipo SERVICIO ("${categoria.nombre}" es ${categoria.tipo})`,
      400,
      'CATEGORIA_INVALIDA',
    );
  }
}

async function validarNombreUnico(hogarId: string, nombre: string, transaction: Transaction, excluirId?: string) {
  if (await serviciosRepository.existeNombreActivo(hogarId, nombre, { excluirId, transaction })) {
    throw new AppError('Ya existe un servicio recurrente con ese nombre en el hogar', 409, 'SERVICIO_DUPLICADO');
  }
}

/** Resume los pagos de un servicio en el periodo: suma, cuántos y quién pagó el más reciente. */
function resumirPagos(pagos: PagoDeServicio[]) {
  if (pagos.length === 0) return { pagado: false as const };
  return {
    pagado: true as const,
    valorCop: pagos.reduce((suma, p) => suma + p.valorCop, 0),
    pagadoPor: pagos[0]!.pagadoPor, // el más reciente
    cantidadPagos: pagos.length,
  };
}

export const serviciosService = {
  /**
   * Servicios activos con su estado en el periodo (por defecto, el mes actual en la zona del usuario):
   * fecha de vencimiento, si ya se pagó y cuántos días faltan. Ordenados por fecha de vencimiento.
   */
  async listar(hogarId: string, usuarioId: string, periodoPedido?: string) {
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');

    const zonaHoraria = zonaValida(await usuariosRepository.obtenerZonaHoraria(usuarioId));
    const hoy = hoyEnZona(zonaHoraria);
    const periodo = periodoPedido ?? periodoDeFecha(hoy);
    const p = parsearPeriodo(periodo);

    const servicios = await serviciosRepository.listarActivos(hogarId);
    const pagos = await gastosRepository.pagosDeServicios(
      hogarId,
      servicios.map((s) => s.id),
      primerDiaDelPeriodo(p),
    );

    const lista = servicios
      .map((s) => {
        const vence = fechaVencimiento(p, s.diaVencimiento);
        return {
          ...s,
          fechaVencimiento: vence,
          diasParaVencer: diasEntre(hoy, vence),
          ...resumirPagos(pagos.filter((pg) => pg.servicioRecurrenteId === s.id)),
        };
      })
      .sort((a, b) => a.fechaVencimiento.localeCompare(b.fechaVencimiento) || a.nombre.localeCompare(b.nombre, 'es'));

    return { periodo, hoy, zonaHoraria, servicios: lista };
  },

  async crear(hogarId: string, usuarioId: string, datos: CrearServicioEntrada, ctx: ContextoPeticion) {
    const servicioId = await sequelize.transaction(async (transaction) => {
      await bloquearHogar(hogarId, transaction);
      await validarCategoria(hogarId, datos.categoriaId, transaction);
      await validarNombreUnico(hogarId, datos.nombre, transaction);
      if ((await serviciosRepository.contarActivos(hogarId, { transaction })) >= env.MAX_SERVICIOS_POR_HOGAR) {
        throw new AppError(
          `El hogar ya tiene ${env.MAX_SERVICIOS_POR_HOGAR} servicios recurrentes activos`,
          409,
          'LIMITE_SERVICIOS',
          { maximo: env.MAX_SERVICIOS_POR_HOGAR },
        );
      }

      const { id } = await serviciosRepository.crear(hogarId, datos, { transaction });
      await auditoriaRepository.registrar(
        { accion: 'CREAR_SERVICIO', entidad: 'servicios_recurrentes', entidadId: id, hogarId, usuarioId, datos: { ...datos }, ip: ctx.ip },
        { transaction },
      );
      return id;
    });
    return (await serviciosRepository.obtenerActivo(hogarId, servicioId))!;
  },

  async editar(hogarId: string, servicioId: string, usuarioId: string, cambios: EditarServicioEntrada, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      await bloquearHogar(hogarId, transaction);
      const antes = await serviciosRepository.obtenerActivo(hogarId, servicioId, { transaction });
      if (!antes) throw new NoEncontradoError('Servicio recurrente');
      if (cambios.categoriaId !== undefined) await validarCategoria(hogarId, cambios.categoriaId, transaction);
      if (cambios.nombre !== undefined) await validarNombreUnico(hogarId, cambios.nombre, transaction, servicioId);

      await serviciosRepository.actualizar(hogarId, servicioId, cambios, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'EDITAR_SERVICIO',
          entidad: 'servicios_recurrentes',
          entidadId: servicioId,
          hogarId,
          usuarioId,
          datos: {
            antes: {
              categoriaId: antes.categoria?.id ?? null,
              nombre: antes.nombre,
              proveedor: antes.proveedor,
              diaVencimiento: antes.diaVencimiento,
              diasRecordatorio: antes.diasRecordatorio,
            },
            cambios,
          },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
    return (await serviciosRepository.obtenerActivo(hogarId, servicioId))!;
  },

  /** Borrado lógico. Los gastos históricos del servicio se conservan. */
  async inactivar(hogarId: string, servicioId: string, usuarioId: string, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      await bloquearHogar(hogarId, transaction);
      const servicio = await serviciosRepository.obtenerActivo(hogarId, servicioId, { transaction });
      if (!servicio) throw new NoEncontradoError('Servicio recurrente');
      await serviciosRepository.inactivar(hogarId, servicioId, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'INACTIVAR_SERVICIO',
          entidad: 'servicios_recurrentes',
          entidadId: servicioId,
          hogarId,
          usuarioId,
          datos: { nombre: servicio.nombre },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
  },
};
