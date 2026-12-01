/**
 * Transferencias sugeridas para dejar a todos en cero. Función pura.
 *
 * Convención de saldos (vw_saldos_miembros): saldo > 0 → le deben; saldo < 0 → debe.
 *
 * Algoritmo voraz: en cada paso, el que más debe le paga al que más le deben el menor de los dos montos,
 * hasta saldar. Da a lo sumo n − 1 transferencias, y con dos miembros, una sola.
 * Empates: se ordena por usuarioId para que el resultado sea estable.
 */

export type SaldoMiembro = { usuarioId: string; saldoCop: number };
export type Transferencia = { deUsuarioId: string; paraUsuarioId: string; valorCop: number };

export function transferenciasSugeridas(saldos: SaldoMiembro[]): Transferencia[] {
  for (const s of saldos) {
    if (!Number.isSafeInteger(s.saldoCop)) throw new RangeError(`Saldo no entero: ${s.saldoCop}`);
  }
  const porMonto = (a: { monto: number; usuarioId: string }, b: { monto: number; usuarioId: string }) =>
    b.monto - a.monto || a.usuarioId.localeCompare(b.usuarioId);

  const deudores = saldos.filter((s) => s.saldoCop < 0).map((s) => ({ usuarioId: s.usuarioId, monto: -s.saldoCop }));
  const acreedores = saldos.filter((s) => s.saldoCop > 0).map((s) => ({ usuarioId: s.usuarioId, monto: s.saldoCop }));

  const transferencias: Transferencia[] = [];
  while (deudores.length > 0 && acreedores.length > 0) {
    deudores.sort(porMonto);
    acreedores.sort(porMonto);
    const d = deudores[0]!;
    const a = acreedores[0]!;
    const valor = Math.min(d.monto, a.monto);
    transferencias.push({ deUsuarioId: d.usuarioId, paraUsuarioId: a.usuarioId, valorCop: valor });
    d.monto -= valor;
    a.monto -= valor;
    if (d.monto === 0) deudores.shift();
    if (a.monto === 0) acreedores.shift();
  }
  // Si los saldos no suman 0 (p. ej. un miembro retirado con saldo pendiente), queda un remanente sin
  // contraparte: no se inventa una transferencia para él.
  return transferencias;
}
