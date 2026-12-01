import { sequelize } from '../db/sequelize.js';
import { AppError, NoEncontradoError, ProhibidoError } from '../errors/app-error.js';
import { hogaresRepository } from '../repositories/hogares.repository.js';
import { miembrosRepository } from '../repositories/miembros.repository.js';
import { liquidacionesRepository } from '../repositories/liquidaciones.repository.js';
import { saldosRepository } from '../repositories/saldos.repository.js';
import { permisosRepository } from '../repositories/permisos.repository.js';
import { usuariosRepository } from '../repositories/usuarios.repository.js';
import { auditoriaRepository } from '../repositories/auditoria.repository.js';
import type { CrearLiquidacionEntrada, ListarLiquidacionesQuery } from '../schemas/liquidaciones.schema.js';
import type { ContextoPeticion } from '../utils/contexto-peticion.js';
import { hoyEnZona, zonaValida } from '../utils/fechas.js';
import { saldosService } from './saldos.service.js';

export const liquidacionesService = {
  /**
   * Registra un pago entre dos miembros. Sin `miembros.gestionar`, el usuario solo puede registrar pagos
   * donde él paga o recibe. Si el valor supera la deuda actual entre ambos, se acepta con advertencia.
   */
  async crear(hogarId: string, actorId: string, datos: CrearLiquidacionEntrada, ctx: ContextoPeticion) {
    const hoy = hoyEnZona(zonaValida(await usuariosRepository.obtenerZonaHoraria(actorId)));
    const fechaLiquidacion = datos.fechaLiquidacion ?? hoy;
    if (fechaLiquidacion > hoy) {
      throw new AppError(`La fecha de la liquidación no puede ser futura (hoy es ${hoy})`, 400, 'FECHA_INVALIDA');
    }
    const deUsuarioId = datos.deUsuarioId ?? actorId;
    const { paraUsuarioId } = datos;
    if (deUsuarioId === paraUsuarioId) {
      throw new AppError('Quien paga y quien recibe deben ser personas distintas', 400, 'LIQUIDACION_INVALIDA');
    }
    if (actorId !== deUsuarioId && actorId !== paraUsuarioId) {
      if (!(await permisosRepository.tienePermiso(actorId, hogarId, 'miembros.gestionar'))) {
        throw new ProhibidoError('Solo puedes registrar pagos en los que tú pagas o recibes');
      }
    }

    const { liquidacionId, deudaPrevia } = await sequelize.transaction(async (transaction) => {
      // Bloqueo del hogar: la deuda que se compara es la del momento del registro.
      if (!(await hogaresRepository.bloquear(hogarId, transaction))) throw new NoEncontradoError('Hogar');
      const activos = new Set((await miembrosRepository.listarParaReparto(hogarId, { transaction })).map((m) => m.usuarioId));
      if (!activos.has(deUsuarioId) || !activos.has(paraUsuarioId)) {
        throw new AppError('Quien paga y quien recibe deben ser miembros activos del hogar', 400, 'MIEMBRO_INVALIDO');
      }

      // Lo que "de" le debe a "para": lo máximo que puede pagarle sin que ninguno de los dos se pase de cero.
      const saldos = new Map((await saldosRepository.porMiembro(hogarId, { transaction })).map((s) => [s.usuarioId, s.saldoCop]));
      const deudaPrevia = Math.max(0, Math.min(-(saldos.get(deUsuarioId) ?? 0), saldos.get(paraUsuarioId) ?? 0));

      const { id } = await liquidacionesRepository.crear(
        {
          hogarId,
          deUsuarioId,
          paraUsuarioId,
          valorCop: datos.valorCop,
          fechaLiquidacion,
          nota: datos.nota ?? null,
          creadoPorId: actorId,
        },
        { transaction },
      );
      await auditoriaRepository.registrar(
        {
          accion: 'CREAR_LIQUIDACION',
          entidad: 'liquidaciones',
          entidadId: id,
          hogarId,
          usuarioId: actorId,
          datos: { deUsuarioId, paraUsuarioId, valorCop: datos.valorCop, fechaLiquidacion, deudaPrevia },
          ip: ctx.ip,
        },
        { transaction },
      );
      return { liquidacionId: id, deudaPrevia };
    });

    const [liquidacion, saldos] = await Promise.all([
      liquidacionesRepository.obtenerActiva(hogarId, liquidacionId),
      saldosService.obtener(hogarId),
    ]);
    const advertencia = datos.valorCop > deudaPrevia ? `El pago supera la deuda; ahora ${saldos.resumen}` : undefined;
    return { liquidacion: liquidacion!, saldos, ...(advertencia && { advertencia }) };
  },

  async listar(hogarId: string, q: ListarLiquidacionesQuery) {
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');
    const { items, total } = await liquidacionesRepository.listar(
      hogarId,
      { desde: q.desde, hasta: q.hasta, usuarioId: q.usuarioId },
      q.pagina,
      q.limite,
    );
    return { items, paginacion: { pagina: q.pagina, limite: q.limite, total } };
  },

  /** Anulación (borrado lógico). Con `liquidaciones.eliminar`, o si el usuario la registró. */
  async anular(hogarId: string, liquidacionId: string, actorId: string, ctx: ContextoPeticion) {
    await sequelize.transaction(async (transaction) => {
      if (!(await hogaresRepository.bloquear(hogarId, transaction))) throw new NoEncontradoError('Hogar');
      const l = await liquidacionesRepository.obtenerActiva(hogarId, liquidacionId, { transaction });
      if (!l) throw new NoEncontradoError('Liquidación', true);
      const puede =
        l.creadoPorId === actorId || (await permisosRepository.tienePermiso(actorId, hogarId, 'liquidaciones.eliminar'));
      if (!puede) throw new ProhibidoError('Solo puedes anular las liquidaciones que tú registraste');

      await liquidacionesRepository.anular(hogarId, liquidacionId, { transaction });
      await auditoriaRepository.registrar(
        {
          accion: 'ANULAR_LIQUIDACION',
          entidad: 'liquidaciones',
          entidadId: liquidacionId,
          hogarId,
          usuarioId: actorId,
          datos: {
            deUsuarioId: l.de.usuarioId,
            paraUsuarioId: l.para.usuarioId,
            valorCop: l.valorCop,
            fechaLiquidacion: l.fechaLiquidacion,
          },
          ip: ctx.ip,
        },
        { transaction },
      );
    });
  },
};
