import { describe, expect, it } from 'vitest';
import { transferenciasSugeridas, type SaldoMiembro, type Transferencia } from '../../src/utils/liquidacion.js';
import { formatearCop } from '../../src/utils/moneda.js';

/** Aplica las transferencias a los saldos: quien paga sube, quien recibe baja. */
function aplicar(saldos: SaldoMiembro[], ts: Transferencia[]) {
  const m = new Map(saldos.map((s) => [s.usuarioId, s.saldoCop]));
  for (const t of ts) {
    m.set(t.deUsuarioId, m.get(t.deUsuarioId)! + t.valorCop);
    m.set(t.paraUsuarioId, m.get(t.paraUsuarioId)! - t.valorCop);
  }
  return [...m.values()];
}

describe('transferenciasSugeridas', () => {
  it('2 miembros: un solo pago del que debe al que le deben', () => {
    expect(transferenciasSugeridas([{ usuarioId: 'A', saldoCop: -100000 }, { usuarioId: 'B', saldoCop: 100000 }])).toEqual([
      { deUsuarioId: 'A', paraUsuarioId: 'B', valorCop: 100000 },
    ]);
  });

  it('3 miembros con dos deudores: ambos le pagan al acreedor y todos quedan en 0', () => {
    const saldos = [
      { usuarioId: 'A', saldoCop: 90000 },
      { usuarioId: 'B', saldoCop: -60000 },
      { usuarioId: 'C', saldoCop: -30000 },
    ];
    const ts = transferenciasSugeridas(saldos);
    expect(ts).toEqual([
      { deUsuarioId: 'B', paraUsuarioId: 'A', valorCop: 60000 },
      { deUsuarioId: 'C', paraUsuarioId: 'A', valorCop: 30000 },
    ]);
    expect(aplicar(saldos, ts)).toEqual([0, 0, 0]);
  });

  it('3 miembros con dos acreedores: el que más debe le paga primero al que más le deben', () => {
    const saldos = [
      { usuarioId: 'A', saldoCop: -100000 },
      { usuarioId: 'B', saldoCop: 70000 },
      { usuarioId: 'C', saldoCop: 30000 },
    ];
    const ts = transferenciasSugeridas(saldos);
    expect(ts).toEqual([
      { deUsuarioId: 'A', paraUsuarioId: 'B', valorCop: 70000 },
      { deUsuarioId: 'A', paraUsuarioId: 'C', valorCop: 30000 },
    ]);
    expect(aplicar(saldos, ts)).toEqual([0, 0, 0]);
  });

  it('todo en cero: sin transferencias', () => {
    expect(transferenciasSugeridas([{ usuarioId: 'A', saldoCop: 0 }, { usuarioId: 'B', saldoCop: 0 }])).toEqual([]);
    expect(transferenciasSugeridas([])).toEqual([]);
  });

  it('residuos de pesos: saldos impares se saldan exactos, al peso', () => {
    const saldos = [
      { usuarioId: 'A', saldoCop: 33334 },
      { usuarioId: 'B', saldoCop: -16667 },
      { usuarioId: 'C', saldoCop: -16667 },
    ];
    const ts = transferenciasSugeridas(saldos);
    expect(ts.reduce((s, t) => s + t.valorCop, 0)).toBe(33334);
    expect(aplicar(saldos, ts)).toEqual([0, 0, 0]);
    expect(transferenciasSugeridas([{ usuarioId: 'A', saldoCop: 1 }, { usuarioId: 'B', saldoCop: -1 }])).toEqual([
      { deUsuarioId: 'B', paraUsuarioId: 'A', valorCop: 1 },
    ]);
  });

  it('N miembros con saldos aleatorios que suman 0: a lo sumo n−1 pagos y todos quedan en 0', () => {
    let semilla = 7;
    const aleatorio = () => ((semilla = (semilla * 48271) % 2147483647) % 400001) - 200000;
    for (let ronda = 0; ronda < 50; ronda++) {
      const n = 2 + (ronda % 7);
      const saldos = Array.from({ length: n - 1 }, (_, i) => ({ usuarioId: `U${i}`, saldoCop: aleatorio() }));
      saldos.push({ usuarioId: `U${n - 1}`, saldoCop: -saldos.reduce((s, x) => s + x.saldoCop, 0) });
      const ts = transferenciasSugeridas(saldos);
      expect(ts.length).toBeLessThanOrEqual(n - 1);
      expect(ts.every((t) => t.valorCop > 0)).toBe(true);
      expect(aplicar(saldos, ts).every((v) => v === 0)).toBe(true);
    }
  });

  it('rechaza saldos no enteros', () => {
    expect(() => transferenciasSugeridas([{ usuarioId: 'A', saldoCop: 0.5 }])).toThrow(RangeError);
  });
});

describe('formatearCop', () => {
  it.each([
    [556483, '$556.483'],
    [100000, '$100.000'],
    [1234567890, '$1.234.567.890'],
    [999, '$999'],
    [0, '$0'],
    [-50000, '-$50.000'],
  ])('%i → %s', (valor, esperado) => {
    expect(formatearCop(valor)).toBe(esperado);
  });
});
