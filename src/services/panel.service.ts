import { NoEncontradoError } from '../errors/app-error.js';
import { gastosRepository } from '../repositories/gastos.repository.js';
import { hogaresRepository } from '../repositories/hogares.repository.js';
import { panelRepository } from '../repositories/panel.repository.js';
import { saldosRepository } from '../repositories/saldos.repository.js';
import { usuariosRepository } from '../repositories/usuarios.repository.js';
import type { PanelQuery } from '../schemas/panel.schema.js';
import { hoyEnZona, periodoDeFecha, sumarMeses, zonaValida } from '../utils/fechas.js';
import { formatearCop } from '../utils/moneda.js';
import { porcentajesBps, variacionBps } from '../utils/porcentajes.js';
import { serviciosService } from './servicios.service.js';

/** Un servicio entra en "por pagar" si no se ha pagado en el mes y vence en 7 días o menos (o ya venció). */
const DIAS_AVISO_SERVICIOS = 7;
const CANTIDAD_ULTIMOS_GASTOS = 5;

const aPeriodoDb = (mes: string) => `${mes}-01`;

function textoSaldo(saldoCop: number): string {
  if (saldoCop > 0) return `Te deben ${formatearCop(saldoCop)}`;
  if (saldoCop < 0) return `Debes ${formatearCop(-saldoCop)}`;
  return 'Estás a paz y salvo';
}

export const panelService = {
  /**
   * Panel de inicio del hogar para un mes (por defecto el actual en la zona del usuario, America/Bogota si
   * no tiene): totales del mes y del anterior, gasto por categoría, servicios por pagar, el saldo del
   * usuario y los últimos gastos. Los gastos se agrupan por `periodo` (igual que el listado de gastos).
   */
  async obtener(hogarId: string, usuarioId: string, q: PanelQuery) {
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');

    const zonaHoraria = zonaValida(await usuariosRepository.obtenerZonaHoraria(usuarioId));
    const hoy = hoyEnZona(zonaHoraria);
    const mes = q.mes ?? periodoDeFecha(hoy);
    const periodo = aPeriodoDb(mes);

    const [categorias, totalMesAnteriorCop, ultimosIds, servicios, saldos] = await Promise.all([
      gastosRepository.totalesPorCategoria(hogarId, { periodo }),
      panelRepository.totalDelPeriodo(hogarId, aPeriodoDb(sumarMeses(mes, -1))),
      panelRepository.ultimosIds(hogarId, periodo, CANTIDAD_ULTIMOS_GASTOS),
      serviciosService.listar(hogarId, usuarioId, mes),
      saldosRepository.porMiembro(hogarId),
    ]);

    const totalMesCop = categorias.reduce((s, c) => s + c.totalCop, 0);
    const porcentajes = porcentajesBps(categorias.map((c) => c.totalCop));
    const mio = saldos.find((s) => s.usuarioId === usuarioId);
    const saldoCop = mio?.saldoCop ?? 0;

    return {
      mes,
      hoy,
      zonaHoraria,
      totalMesCop,
      totalMesAnteriorCop,
      variacionBps: variacionBps(totalMesCop, totalMesAnteriorCop),
      porCategoria: categorias.map((c, i) => ({
        categoriaId: c.categoriaId,
        nombre: c.nombre,
        tipo: c.tipo,
        totalCop: c.totalCop,
        porcentajeBps: porcentajes[i]!,
      })),
      serviciosPorPagar: servicios.servicios
        .filter((s) => !s.pagado && s.diasParaVencer <= DIAS_AVISO_SERVICIOS)
        .map((s) => ({ ...s, vencido: s.diasParaVencer < 0 })),
      miSaldo: {
        saldoCop,
        pagadoCop: mio?.pagadoCop ?? 0,
        leCorrespondeCop: mio?.leCorrespondeCop ?? 0,
        entregadoCop: mio?.entregadoCop ?? 0,
        recibidoCop: mio?.recibidoCop ?? 0,
        texto: textoSaldo(saldoCop),
      },
      ultimosGastos: await gastosRepository.obtenerDetalles(hogarId, ultimosIds),
    };
  },
};
