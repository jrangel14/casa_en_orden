/**
 * Formato de pesos colombianos con separador de miles ".", sin decimales: 556483 → "$556.483".
 * Se arma a mano (no con Intl) para que el resultado no dependa de la versión de ICU del servidor.
 */
export function formatearCop(valor: number): string {
  if (!Number.isFinite(valor)) throw new RangeError(`Valor inválido: ${valor}`);
  const entero = Math.round(Math.abs(valor));
  const conMiles = String(entero).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${valor < 0 && entero !== 0 ? '-' : ''}$${conMiles}`;
}
