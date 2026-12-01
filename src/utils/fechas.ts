/**
 * Fechas de calendario del hogar, SIEMPRE en una zona horaria (por defecto America/Bogota), nunca en el
 * UTC del servidor. Funciones puras: `ahora` se puede inyectar para probarlas y para el job de recordatorios.
 * Formatos: fecha 'AAAA-MM-DD', periodo 'AAAA-MM'.
 */

export const ZONA_POR_DEFECTO = 'America/Bogota';

export type Periodo = { anio: number; mes: number }; // mes 1–12

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const dos = (n: number) => String(n).padStart(2, '0');

/** La zona si es una zona IANA válida; si no (o si viene vacía), America/Bogota. */
export function zonaValida(zona?: string | null): string {
  if (!zona) return ZONA_POR_DEFECTO;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zona });
    return zona;
  } catch {
    return ZONA_POR_DEFECTO;
  }
}

/** Fecha de hoy ('AAAA-MM-DD') en la zona dada. */
export function hoyEnZona(zona: string, ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zonaValida(zona),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ahora);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)!.value;
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

/** 'AAAA-MM-DD' → 'AAAA-MM'. */
export function periodoDeFecha(fecha: string): string {
  return fecha.slice(0, 7);
}

/** 'AAAA-MM' → { anio, mes }. Lanza si el formato o el mes no son válidos. */
export function parsearPeriodo(periodo: string): Periodo {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(periodo);
  if (!m) throw new RangeError(`Periodo inválido: ${periodo}`);
  return { anio: Number(m[1]), mes: Number(m[2]) };
}

export function formatearPeriodo({ anio, mes }: Periodo): string {
  return `${anio}-${dos(mes)}`;
}

/** Días del mes (considera bisiestos). */
export function diasEnMes({ anio, mes }: Periodo): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/** Primer día del periodo ('AAAA-MM-01'): es el valor de `gastos.periodo`. */
export function primerDiaDelPeriodo(p: Periodo): string {
  return `${formatearPeriodo(p)}-01`;
}

/**
 * Fecha de vencimiento de un servicio en el periodo: su `dia_vencimiento`, o el último día del mes si el
 * mes es más corto (día 31 en febrero → 28 o 29; día 31 en abril → 30).
 */
export function fechaVencimiento(p: Periodo, diaVencimiento: number): string {
  const dia = Math.min(Math.max(1, diaVencimiento), diasEnMes(p));
  return `${formatearPeriodo(p)}-${dos(dia)}`;
}

/** Días de calendario de `desde` a `hasta` (ambas 'AAAA-MM-DD'). Negativo si `hasta` es anterior. */
export function diasEntre(desde: string, hasta: string): number {
  const utc = (f: string) => {
    const [a, m, d] = f.split('-').map(Number);
    return Date.UTC(a!, m! - 1, d!);
  };
  return Math.round((utc(hasta) - utc(desde)) / MS_POR_DIA);
}

/** Suma (o resta, si n < 0) meses a un periodo 'AAAA-MM'. */
export function sumarMeses(periodo: string, n: number): string {
  const { anio, mes } = parsearPeriodo(periodo);
  const total = anio * 12 + (mes - 1) + n;
  return formatearPeriodo({ anio: Math.floor(total / 12), mes: (total % 12) + 1 });
}

/** Cantidad de meses de `desde` a `hasta`, ambos incluidos (0 o negativo si `desde` es posterior). */
export function mesesEntre(desde: string, hasta: string): number {
  const a = parsearPeriodo(desde);
  const b = parsearPeriodo(hasta);
  return (b.anio - a.anio) * 12 + (b.mes - a.mes) + 1;
}
