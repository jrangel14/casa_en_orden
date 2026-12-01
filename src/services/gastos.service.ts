import type { Transaction } from 'sequelize';
import { sequelize } from '../db/sequelize.js';
import { AppError, NoEncontradoError, ProhibidoError } from '../errors/app-error.js';
import { hogaresRepository, type HogarDatos } from '../repositories/hogares.repository.js';
import { miembrosRepository } from '../repositories/miembros.repository.js';
import { categoriasRepository } from '../repositories/categorias.repository.js';
import { serviciosRepository } from '../repositories/servicios.repository.js';
import { gastosRepository, type GastoBase } from '../repositories/gastos.repository.js';
import { permisosRepository } from '../repositories/permisos.repository.js';
import { usuariosRepository } from '../repositories/usuarios.repository.js';
import { auditoriaRepository } from '../repositories/auditoria.repository.js';
import type { CrearGastoEntrada, EditarGastoEntrada, ListarGastosQuery } from '../schemas/gastos.schema.js';
import type { ContextoPeticion } from '../utils/contexto-peticion.js';
import { hoyEnZona, periodoDeFecha, zonaValida } from '../utils/fechas.js';
import { repartirIgual, repartirPorPorcentaje, validarRepartoManual, type Parte } from '../utils/reparto.js';

/**
 * ¿Puede el usuario editar o inactivar este gasto? Sí si tiene `gastos.editar_todos` en el hogar, o si
 * tiene `gastos.editar_propios` y él creó el gasto (fn_tiene_permiso + creado_por_id).
 */
export async function puedeEditarGasto(usuarioId: string, hogarId: string, creadoPorId: string): Promise<boolean> {
  if (await permisosRepository.tienePermiso(usuarioId, hogarId, 'gastos.editar_todos')) return true;
  return creadoPorId === usuarioId && (await permisosRepository.tienePermiso(usuarioId, hogarId, 'gastos.editar_propios'));
}

async function bloquearHogar(hogarId: string, transaction: Transaction): Promise<HogarDatos> {
  const hogar = await hogaresRepository.bloquear(hogarId, transaction);
  if (!hogar) throw new NoEncontradoError('Hogar');
  return hogar;
}

/** 'AAAA-MM' → 'AAAA-MM-01' (así se guarda gastos.periodo). */
const aPeriodoDb = (periodo: string) => `${periodo}-01`;

/** La fecha del gasto no puede ser futura en la zona del usuario (America/Bogota por defecto). */
async function validarFechaNoFutura(usuarioId: string, fechaGasto: string) {
  const hoy = hoyEnZona(zonaValida(await usuariosRepository.obtenerZonaHoraria(usuarioId)));
  if (fechaGasto > hoy) {
    throw new AppError(`La fecha del gasto no puede ser futura (hoy es ${hoy})`, 400, 'FECHA_INVALIDA');
  }
}

async function validarCategoria(hogarId: string, categoriaId: string, transaction: Transaction) {
  const categoria = await categoriasRepository.obtenerActiva(hogarId, categoriaId, { transaction });
  if (!categoria) throw new NoEncontradoError('Categoría', true);
  return categoria;
}

/** Servicio activo del hogar, con la misma categoría del gasto y sin otro gasto activo en el periodo. */
async function validarServicio(
  hogarId: string,
  servicioId: string,
  categoriaId: string,
  periodoDb: string,
  transaction: Transaction,
  excluirGastoId?: string,
) {
  const servicio = await serviciosRepository.obtenerActivo(hogarId, servicioId, { transaction });
  if (!servicio) throw new NoEncontradoError('Servicio recurrente');
  if (servicio.categoria?.id !== categoriaId) {
    throw new AppError(
      `El servicio "${servicio.nombre}" es de la categoría "${servicio.categoria?.nombre ?? '?'}": el gasto debe usar esa misma categoría`,
      400,
      'SERVICIO_CATEGORIA_DISTINTA',
    );
  }
  if (await gastosRepository.existeGastoDeServicio(hogarId, servicioId, periodoDb, { excluirId: excluirGastoId, transaction })) {
    throw new AppError(
      `Ya hay un gasto activo de "${servicio.nombre}" en el periodo ${periodoDb.slice(0, 7)}`,
      409,
      'GASTO_SERVICIO_DUPLICADO',
    );
  }
}

/** Reparto final: el manual (validado) o el automático según el modo del hogar; residuo al pagador. */
function calcularReparto(
  hogar: HogarDatos,
  miembros: { usuarioId: string; porcentajeBps: number }[],
  valorCop: number,
  pagadorId: string,
  manual?: Parte[],
): Parte[] {
  if (manual) {
    const error = validarRepartoManual(
      valorCop,
      manual,
      miembros.map((m) => m.usuarioId),
    );
    if (error) {
      const mensajes = {
        VACIO: 'El reparto no puede estar vacío',
        REPETIDO: 'Un miembro aparece más de una vez en el reparto',
        NO_ES_MIEMBRO: 'El reparto incluye a alguien que no es miembro activo del hogar',
        VALOR_INVALIDO: 'Los valores del reparto deben ser enteros mayores o iguales a 0',
        SUMA_DISTINTA: 'El reparto debe sumar exactamente el valor del gasto',
      } as const;
      throw new AppError(mensajes[error.tipo], 400, 'REPARTO_INVALIDO', { ...error });
    }
    return manual.filter((p) => p.valorCop > 0);
  }
  return hogar.modoReparto === 'PERSONALIZADO'
    ? repartirPorPorcentaje(valorCop, miembros, pagadorId)
    : repartirIgual(
        valorCop,
        miembros.map((m) => m.usuarioId),
        pagadorId,
      );
}

async function detalleOFallar(hogarId: string, gastoId: string) {
  const [detalle] = await gastosRepository.obtenerDetalles(hogarId, [gastoId]);
  if (!detalle) throw new NoEncontradoError('Gasto');
  return detalle;
}

export const gastosService = {
  async crear(hogarId: string, usuarioId: string, datos: CrearGastoEntrada, ctx: ContextoPeticion) {
    await validarFechaNoFutura(usuarioId, datos.fechaGasto);
    const periodoDb = aPeriodoDb(datos.periodo ?? periodoDeFecha(datos.fechaGasto));
    const pagadorId = datos.pagadoPorId ?? usuarioId;

    const gastoId = await sequelize.transaction(async (transaction) => {
      // Bloqueo del hogar: miembros y porcentajes no cambian a mitad del reparto, y el chequeo de
      // "un gasto por servicio y periodo" no se salta con peticiones simultáneas.
      const hogar = await bloquearHogar(hogarId, transaction);
      await validarCategoria(hogarId, datos.categoriaId, transaction);
      const miembros = await miembrosRepository.listarParaReparto(hogarId, { transaction });
      if (!miembros.some((m) => m.usuarioId === pagadorId)) {
        throw new AppError('Quien pagó debe ser miembro activo del hogar', 400, 'PAGADOR_INVALIDO');
      }
      if (datos.servicioRecurrenteId) {
        await validarServicio(hogarId, datos.servicioRecurrenteId, datos.categoriaId, periodoDb, transaction);
      }
      const reparto = calcularReparto(hogar, miembros, datos.valorCop, pagadorId, datos.reparto);

      const { id } = await gastosRepository.crear(
        {
          hogarId,
          categoriaId: datos.categoriaId,
          servicioRecurrenteId: datos.servicioRecurrenteId ?? null,
          pagadoPorId: pagadorId,
          creadoPorId: usuarioId,
          valorCop: datos.valorCop,
          fechaGasto: datos.fechaGasto,
          periodo: periodoDb,
          comercio: datos.comercio ?? null,
          nota: datos.nota ?? null,
        },
        { transaction },
      );
      await gastosRepository.crearReparto(hogarId, id, reparto, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'CREAR_GASTO',
          entidad: 'gastos',
          entidadId: id,
          hogarId,
          usuarioId,
          datos: { valorCop: datos.valorCop, categoriaId: datos.categoriaId, periodo: periodoDb.slice(0, 7), pagadoPorId: pagadorId, reparto },
          ip: ctx.ip,
        },
        { transaction },
      );
      return id;
    });
    return detalleOFallar(hogarId, gastoId);
  },

  async listar(hogarId: string, usuarioId: string, q: ListarGastosQuery) {
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');
    const periodo = q.periodo ?? periodoDeFecha(hoyEnZona(zonaValida(await usuariosRepository.obtenerZonaHoraria(usuarioId))));
    const filtros = {
      periodo: aPeriodoDb(periodo),
      categoriaId: q.categoriaId,
      tipo: q.tipo,
      pagadoPorId: q.pagadoPorId,
      servicioRecurrenteId: q.servicioRecurrenteId,
    };
    const [{ ids, total }, porCategoria] = await Promise.all([
      gastosRepository.listarIds(hogarId, filtros, q.pagina, q.limite),
      gastosRepository.totalesPorCategoria(hogarId, filtros),
    ]);
    return {
      periodo,
      items: await gastosRepository.obtenerDetalles(hogarId, ids),
      paginacion: { pagina: q.pagina, limite: q.limite, total },
      totales: { totalCop: porCategoria.reduce((s, c) => s + c.totalCop, 0), porCategoria },
    };
  },

  obtener(hogarId: string, gastoId: string) {
    return detalleOFallar(hogarId, gastoId);
  },

  async editar(hogarId: string, gastoId: string, usuarioId: string, cambios: EditarGastoEntrada, ctx: ContextoPeticion) {
    if (cambios.fechaGasto !== undefined) await validarFechaNoFutura(usuarioId, cambios.fechaGasto);

    await sequelize.transaction(async (transaction) => {
      const hogar = await bloquearHogar(hogarId, transaction);
      const antes = await gastosRepository.obtenerActivo(hogarId, gastoId, { transaction });
      if (!antes) throw new NoEncontradoError('Gasto');
      if (!(await puedeEditarGasto(usuarioId, hogarId, antes.creadoPorId))) {
        throw new ProhibidoError('Solo puedes editar los gastos que tú registraste');
      }
      const repartoAntes = await gastosRepository.repartoActual(gastoId, { transaction });

      // Periodo: el enviado; si no se envía pero cambia la fecha, sigue a la fecha solo si antes
      // coincidía con el mes de la fecha (si era distinto, se eligió a propósito y se conserva).
      const fechaGasto = cambios.fechaGasto ?? antes.fechaGasto;
      let periodoDb = antes.periodo;
      if (cambios.periodo !== undefined) periodoDb = aPeriodoDb(cambios.periodo);
      else if (cambios.fechaGasto !== undefined && antes.periodo.slice(0, 7) === antes.fechaGasto.slice(0, 7)) {
        periodoDb = aPeriodoDb(periodoDeFecha(fechaGasto));
      }

      const despues: Omit<GastoBase, 'id'> = {
        categoriaId: cambios.categoriaId ?? antes.categoriaId,
        servicioRecurrenteId: cambios.servicioRecurrenteId === undefined ? antes.servicioRecurrenteId : cambios.servicioRecurrenteId,
        pagadoPorId: cambios.pagadoPorId ?? antes.pagadoPorId,
        creadoPorId: antes.creadoPorId,
        valorCop: cambios.valorCop ?? antes.valorCop,
        fechaGasto,
        periodo: periodoDb,
        comercio: cambios.comercio === undefined ? antes.comercio : cambios.comercio,
        nota: cambios.nota === undefined ? antes.nota : cambios.nota,
      };

      if (cambios.categoriaId !== undefined) await validarCategoria(hogarId, despues.categoriaId, transaction);
      const miembros = await miembrosRepository.listarParaReparto(hogarId, { transaction });
      const recalcular = cambios.valorCop !== undefined || cambios.pagadoPorId !== undefined || cambios.reparto !== undefined;
      // Al recalcular, el pagador recibe el residuo: tiene que seguir siendo miembro activo.
      if ((cambios.pagadoPorId !== undefined || recalcular) && !miembros.some((m) => m.usuarioId === despues.pagadoPorId)) {
        throw new AppError('Quien pagó debe ser miembro activo del hogar', 400, 'PAGADOR_INVALIDO');
      }
      // Revalidar el servicio si cambia el servicio, la categoría o el periodo.
      if (
        despues.servicioRecurrenteId &&
        (cambios.servicioRecurrenteId !== undefined || cambios.categoriaId !== undefined || despues.periodo !== antes.periodo)
      ) {
        await validarServicio(hogarId, despues.servicioRecurrenteId, despues.categoriaId, despues.periodo, transaction, gastoId);
      }

      let repartoDespues = repartoAntes;
      if (recalcular) {
        repartoDespues = calcularReparto(hogar, miembros, despues.valorCop, despues.pagadoPorId, cambios.reparto);
        await gastosRepository.sincronizarReparto(hogarId, gastoId, repartoDespues, { transaction });
      }

      const { creadoPorId: _c, ...actualizables } = despues;
      await gastosRepository.actualizar(hogarId, gastoId, actualizables, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'EDITAR_GASTO',
          entidad: 'gastos',
          entidadId: gastoId,
          hogarId,
          usuarioId,
          datos: {
            antes: { ...antes, periodo: antes.periodo.slice(0, 7), reparto: repartoAntes },
            despues: { ...despues, periodo: despues.periodo.slice(0, 7), reparto: repartoDespues },
          },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
    return detalleOFallar(hogarId, gastoId);
  },

  /** Borrado lógico del gasto y su reparto, en una transacción. */
  async inactivar(hogarId: string, gastoId: string, usuarioId: string, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      await bloquearHogar(hogarId, transaction);
      const gasto = await gastosRepository.obtenerActivo(hogarId, gastoId, { transaction });
      if (!gasto) throw new NoEncontradoError('Gasto');
      if (!(await puedeEditarGasto(usuarioId, hogarId, gasto.creadoPorId))) {
        throw new ProhibidoError('Solo puedes eliminar los gastos que tú registraste');
      }
      await gastosRepository.inactivar(hogarId, gastoId, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'INACTIVAR_GASTO',
          entidad: 'gastos',
          entidadId: gastoId,
          hogarId,
          usuarioId,
          datos: { valorCop: gasto.valorCop, categoriaId: gasto.categoriaId, periodo: gasto.periodo.slice(0, 7) },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
  },
};
