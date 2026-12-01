/**
 * Reparto de un gasto entre miembros, en pesos ENTEROS. Funciones puras (sin base de datos).
 * Regla del residuo: lo que sobra de la división entera va al miembro que PAGÓ (D-40).
 * Invariante: la suma de las partes es exactamente el total.
 */

export const TOTAL_BPS = 10000;

export type Parte = { usuarioId: string; valorCop: number };
export type MiembroConPorcentaje = { usuarioId: string; porcentajeBps: number };

function exigirEnteroPositivo(total: number) {
  if (!Number.isSafeInteger(total) || total <= 0) throw new RangeError(`Total inválido: ${total}`);
}

/** Suma el residuo al pagador; si el pagador no tenía parte, la crea. Quita las partes en 0. */
function aplicarResiduo(partes: Parte[], residuo: number, pagadorId: string): Parte[] {
  const resultado = partes.map((p) => ({ ...p }));
  if (residuo > 0) {
    const delPagador = resultado.find((p) => p.usuarioId === pagadorId);
    if (delPagador) delPagador.valorCop += residuo;
    else resultado.push({ usuarioId: pagadorId, valorCop: residuo });
  }
  return resultado.filter((p) => p.valorCop > 0);
}

/**
 * Modo IGUAL: total / n para cada miembro; el residuo (0 a n-1 pesos) va al pagador.
 * Ej.: 321.501 entre 2, pagado por A → A 160.751, B 160.750.
 */
export function repartirIgual(total: number, usuarioIds: string[], pagadorId: string): Parte[] {
  exigirEnteroPositivo(total);
  const unicos = [...new Set(usuarioIds)];
  if (unicos.length === 0) throw new RangeError('No hay miembros para repartir');
  const base = Math.floor(total / unicos.length);
  const residuo = total - base * unicos.length;
  return aplicarResiduo(
    unicos.map((usuarioId) => ({ usuarioId, valorCop: base })),
    residuo,
    pagadorId,
  );
}

/**
 * Modo PERSONALIZADO: floor(total × bps / 10000) para cada miembro; el residuo va al pagador.
 * Los porcentajes deben sumar exactamente 10000 (invariante del hogar, D-29).
 */
export function repartirPorPorcentaje(total: number, miembros: MiembroConPorcentaje[], pagadorId: string): Parte[] {
  exigirEnteroPositivo(total);
  const sumaBps = miembros.reduce((s, m) => s + m.porcentajeBps, 0);
  if (sumaBps !== TOTAL_BPS) throw new RangeError(`Los porcentajes suman ${sumaBps} bps y deben sumar ${TOTAL_BPS}`);
  const partes = miembros.map((m) => ({
    usuarioId: m.usuarioId,
    valorCop: Math.floor((total * m.porcentajeBps) / TOTAL_BPS),
  }));
  const residuo = total - partes.reduce((s, p) => s + p.valorCop, 0);
  return aplicarResiduo(partes, residuo, pagadorId);
}

export type ErrorReparto =
  | { tipo: 'VACIO' }
  | { tipo: 'REPETIDO'; usuarioId: string }
  | { tipo: 'NO_ES_MIEMBRO'; usuarioId: string }
  | { tipo: 'VALOR_INVALIDO'; usuarioId: string }
  | { tipo: 'SUMA_DISTINTA'; suma: number; total: number };

/**
 * Valida un reparto manual: no vacío, sin usuarios repetidos, solo miembros activos, valores enteros
 * >= 0 y suma exactamente igual al total. Devuelve el primer error encontrado o null si es válido.
 */
export function validarRepartoManual(total: number, partes: Parte[], miembrosActivos: string[]): ErrorReparto | null {
  if (partes.length === 0) return { tipo: 'VACIO' };
  const vistos = new Set<string>();
  const activos = new Set(miembrosActivos);
  for (const p of partes) {
    if (vistos.has(p.usuarioId)) return { tipo: 'REPETIDO', usuarioId: p.usuarioId };
    vistos.add(p.usuarioId);
    if (!activos.has(p.usuarioId)) return { tipo: 'NO_ES_MIEMBRO', usuarioId: p.usuarioId };
    if (!Number.isSafeInteger(p.valorCop) || p.valorCop < 0) return { tipo: 'VALOR_INVALIDO', usuarioId: p.usuarioId };
  }
  const suma = partes.reduce((s, p) => s + p.valorCop, 0);
  if (suma !== total) return { tipo: 'SUMA_DISTINTA', suma, total };
  return null;
}
