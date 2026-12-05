/**
 * Participación de cada valor en el total, en puntos básicos (10000 = 100 %), repartida por **residuo
 * mayor**: cada uno recibe la parte entera de su proporción y los puntos que faltan para llegar a 10000 van
 * a los de mayor residuo (empate: el de mayor valor, luego el primero). Así la suma es exactamente 10000
 * (o 0 si el total es 0) y nadie se desvía más de 1 punto de su proporción real.
 */
export function porcentajesBps(valores: number[]): number[] {
  if (valores.some((v) => !Number.isInteger(v) || v < 0)) throw new RangeError('Los valores deben ser enteros no negativos');
  const total = valores.reduce((s, v) => s + v, 0);
  if (total === 0) return valores.map(() => 0);

  const partes = valores.map((v, i) => {
    const exacto = v * 10000;
    return { i, v, bps: Math.floor(exacto / total), residuo: exacto % total };
  });
  let faltan = 10000 - partes.reduce((s, p) => s + p.bps, 0);
  for (const p of [...partes].sort((a, b) => b.residuo - a.residuo || b.v - a.v || a.i - b.i)) {
    if (faltan === 0) break;
    p.bps++;
    faltan--;
  }
  return partes.map((p) => p.bps);
}

/** Variación de `actual` frente a `anterior` en puntos básicos, redondeada; null si `anterior` es 0. */
export function variacionBps(actual: number, anterior: number): number | null {
  if (anterior === 0) return null;
  return Math.round(((actual - anterior) * 10000) / anterior);
}
