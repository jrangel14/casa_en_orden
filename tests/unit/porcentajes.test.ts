import { describe, expect, it } from 'vitest';
import { porcentajesBps, variacionBps } from '../../src/utils/porcentajes.js';

describe('porcentajesBps', () => {
  it('reparte en proporción y suma exactamente 10000', () => {
    expect(porcentajesBps([321501, 100000, 50000])).toEqual([6819, 2121, 1060]);
    expect(porcentajesBps([1, 1, 1])).toEqual([3334, 3333, 3333]);
  });

  it('el punto sobrante va al de mayor residuo, no siempre al primero', () => {
    const r = porcentajesBps([1, 2, 4]); // 1428.57 / 2857.14 / 5714.28
    expect(r).toEqual([1429, 2857, 5714]);
    expect(r.reduce((s, v) => s + v, 0)).toBe(10000);
  });

  it('un solo valor = 10000; total 0 = todos en 0; lista vacía = []', () => {
    expect(porcentajesBps([500])).toEqual([10000]);
    expect(porcentajesBps([0, 0])).toEqual([0, 0]);
    expect(porcentajesBps([])).toEqual([]);
  });

  it('rechaza negativos y decimales', () => {
    expect(() => porcentajesBps([-1, 2])).toThrow(RangeError);
    expect(() => porcentajesBps([1.5])).toThrow(RangeError);
  });
});

describe('variacionBps', () => {
  it('sube, baja o se mantiene, redondeado', () => {
    expect(variacionBps(150000, 100000)).toBe(5000);
    expect(variacionBps(50000, 100000)).toBe(-5000);
    expect(variacionBps(100000, 100000)).toBe(0);
    expect(variacionBps(1, 3)).toBe(-6667);
  });

  it('sin mes anterior (0) → null', () => {
    expect(variacionBps(100000, 0)).toBeNull();
    expect(variacionBps(0, 0)).toBeNull();
  });
});
