import type { Transaction } from 'sequelize';
import { AppError, NoEncontradoError } from '../errors/app-error.js';
import { hogaresRepository } from '../repositories/hogares.repository.js';
import { saldosRepository, type SaldoMiembroDatos } from '../repositories/saldos.repository.js';
import { usuariosRepository } from '../repositories/usuarios.repository.js';
import { MAX_MESES_SALDO_MENSUAL, type SaldoMensualQuery } from '../schemas/liquidaciones.schema.js';
import { hoyEnZona, mesesEntre, periodoDeFecha, sumarMeses, zonaValida } from '../utils/fechas.js';
import { transferenciasSugeridas } from '../utils/liquidacion.js';
import { formatearCop } from '../utils/moneda.js';

const MESES_POR_DEFECTO = 6;

export type TransferenciaSugerida = {
  deUsuarioId: string;
  deNombres: string | null;
  paraUsuarioId: string;
  paraNombres: string | null;
  valorCop: number;
};

/** "Camilo le debe $556.483 a Brianis" (una o varias, separadas por "; ") o "Están a paz y salvo". */
export function resumirSaldos(transferencias: TransferenciaSugerida[]): string {
  if (transferencias.length === 0) return 'Están a paz y salvo';
  return transferencias
    .map((t) => `${t.deNombres ?? 'Un miembro'} le debe ${formatearCop(t.valorCop)} a ${t.paraNombres ?? 'otro miembro'}`)
    .join('; ');
}

/** Saldos, transferencias sugeridas (voraz, utils/liquidacion.ts) y resumen en texto. */
function armarSaldos(miembros: SaldoMiembroDatos[]) {
  const nombres = new Map(miembros.map((m) => [m.usuarioId, m.nombres]));
  const transferencias: TransferenciaSugerida[] = transferenciasSugeridas(miembros).map((t) => ({
    deUsuarioId: t.deUsuarioId,
    deNombres: nombres.get(t.deUsuarioId) ?? null,
    paraUsuarioId: t.paraUsuarioId,
    paraNombres: nombres.get(t.paraUsuarioId) ?? null,
    valorCop: t.valorCop,
  }));
  return { miembros, transferenciasSugeridas: transferencias, resumen: resumirSaldos(transferencias) };
}

export const saldosService = {
  /** Saldos actuales del hogar (dentro de una transacción si se pasa `transaction`). */
  async obtener(hogarId: string, transaction?: Transaction) {
    return armarSaldos(await saldosRepository.porMiembro(hogarId, { transaction }));
  },

  /** Igual que `obtener`, validando antes que el hogar esté activo (para el endpoint). */
  async obtenerDeHogar(hogarId: string) {
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');
    return saldosService.obtener(hogarId);
  },

  /**
   * Movimiento por mes y acumulado de cada miembro. Por defecto, los últimos 6 meses hasta el mes actual
   * (zona del usuario); máximo 24 meses.
   */
  async mensual(hogarId: string, usuarioId: string, q: SaldoMensualQuery) {
    if (!(await hogaresRepository.obtener(hogarId))) throw new NoEncontradoError('Hogar');
    const mesActual = periodoDeFecha(hoyEnZona(zonaValida(await usuariosRepository.obtenerZonaHoraria(usuarioId))));
    const hasta = q.hasta ?? (q.desde ? minimo(sumarMeses(q.desde, MESES_POR_DEFECTO - 1), mesActual) : mesActual);
    const desde = q.desde ?? sumarMeses(hasta, -(MESES_POR_DEFECTO - 1));
    const meses = mesesEntre(desde, hasta);
    if (meses < 1) throw new AppError('"desde" no puede ser posterior a "hasta"', 400, 'RANGO_INVALIDO');
    if (meses > MAX_MESES_SALDO_MENSUAL) {
      throw new AppError(`El rango no puede superar ${MAX_MESES_SALDO_MENSUAL} meses (pediste ${meses})`, 400, 'RANGO_INVALIDO', {
        maximo: MAX_MESES_SALDO_MENSUAL,
      });
    }

    const [filas, actuales] = await Promise.all([
      saldosRepository.mensual(hogarId, `${desde}-01`, `${hasta}-01`),
      saldosRepository.porMiembro(hogarId),
    ]);
    const nombres = new Map(actuales.map((m) => [m.usuarioId, m.nombres]));
    const periodos = new Map<string, { periodo: string; miembros: unknown[] }>();
    for (const f of filas) {
      if (!periodos.has(f.periodo)) periodos.set(f.periodo, { periodo: f.periodo, miembros: [] });
      const { periodo: _p, ...datos } = f;
      periodos.get(f.periodo)!.miembros.push({ ...datos, nombres: nombres.get(f.usuarioId) ?? null });
    }
    return { desde, hasta, periodos: [...periodos.values()] };
  },
};

const minimo = (a: string, b: string) => (a < b ? a : b);
