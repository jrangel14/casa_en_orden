import { describe, expect, it } from 'vitest';
import { repartirIgual, repartirPorPorcentaje, validarRepartoManual } from '../../src/utils/reparto.js';

const suma = (partes: { valorCop: number }[]) => partes.reduce((s, p) => s + p.valorCop, 0);
const comoMapa = (partes: { usuarioId: string; valorCop: number }[]) =>
  Object.fromEntries(partes.map((p) => [p.usuarioId, p.valorCop]));

describe('repartirIgual', () => {
  it('321.501 entre A y B, pagado por A → A 160.751, B 160.750', () => {
    const r = repartirIgual(321501, ['A', 'B'], 'A');
    expect(comoMapa(r)).toEqual({ A: 160751, B: 160750 });
  });

  it('el residuo va al pagador aunque no sea el primero de la lista', () => {
    expect(comoMapa(repartirIgual(100, ['A', 'B', 'C'], 'C'))).toEqual({ A: 33, B: 33, C: 34 });
  });

  it('división exacta: sin residuo', () => {
    expect(comoMapa(repartirIgual(90000, ['A', 'B', 'C'], 'B'))).toEqual({ A: 30000, B: 30000, C: 30000 });
  });

  it('total menor que el número de miembros: las partes en 0 se omiten y todo va al pagador', () => {
    expect(repartirIgual(1, ['A', 'B'], 'B')).toEqual([{ usuarioId: 'B', valorCop: 1 }]);
  });

  it('ignora usuarios repetidos', () => {
    expect(comoMapa(repartirIgual(10, ['A', 'A', 'B'], 'A'))).toEqual({ A: 5, B: 5 });
  });

  it.each([1, 7, 999, 321501, 100_000_000])('la suma siempre es el total (%i entre 7)', (total) => {
    expect(suma(repartirIgual(total, ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'd'))).toBe(total);
  });

  it('rechaza totales no enteros, cero o negativos, y la lista vacía', () => {
    expect(() => repartirIgual(10.5, ['A'], 'A')).toThrow(RangeError);
    expect(() => repartirIgual(0, ['A'], 'A')).toThrow(RangeError);
    expect(() => repartirIgual(-5, ['A'], 'A')).toThrow(RangeError);
    expect(() => repartirIgual(10, [], 'A')).toThrow(RangeError);
  });
});

describe('repartirPorPorcentaje', () => {
  it('60/40 de 100.000 → 60.000 / 40.000', () => {
    const r = repartirPorPorcentaje(100000, [{ usuarioId: 'A', porcentajeBps: 6000 }, { usuarioId: 'B', porcentajeBps: 4000 }], 'A');
    expect(comoMapa(r)).toEqual({ A: 60000, B: 40000 });
  });

  it('el residuo va al pagador', () => {
    // 3334/3333/3333 de 100 → 33/33/33 y sobra 1, que va a C (el pagador)
    const r = repartirPorPorcentaje(
      100,
      [
        { usuarioId: 'A', porcentajeBps: 3334 },
        { usuarioId: 'B', porcentajeBps: 3333 },
        { usuarioId: 'C', porcentajeBps: 3333 },
      ],
      'C',
    );
    expect(comoMapa(r)).toEqual({ A: 33, B: 33, C: 34 });
  });

  it('un miembro con 0 % no aparece, salvo que sea el pagador y reciba residuo', () => {
    const miembros = [
      { usuarioId: 'A', porcentajeBps: 10000 },
      { usuarioId: 'B', porcentajeBps: 0 },
    ];
    expect(repartirPorPorcentaje(1000, miembros, 'A')).toEqual([{ usuarioId: 'A', valorCop: 1000 }]);
    expect(repartirPorPorcentaje(1000, miembros, 'B')).toEqual([{ usuarioId: 'A', valorCop: 1000 }]);
  });

  it('sin overflow con el monto máximo (100.000.000)', () => {
    const r = repartirPorPorcentaje(100_000_000, [{ usuarioId: 'A', porcentajeBps: 3333 }, { usuarioId: 'B', porcentajeBps: 6667 }], 'B');
    expect(comoMapa(r)).toEqual({ A: 33_330_000, B: 66_670_000 });
  });

  it('exige que los porcentajes sumen 10000', () => {
    expect(() => repartirPorPorcentaje(100, [{ usuarioId: 'A', porcentajeBps: 5000 }], 'A')).toThrow(/10000/);
  });
});

describe('validarRepartoManual', () => {
  const miembros = ['A', 'B', 'C'];

  it('acepta un reparto válido', () => {
    expect(validarRepartoManual(100, [{ usuarioId: 'A', valorCop: 70 }, { usuarioId: 'B', valorCop: 30 }], miembros)).toBeNull();
  });

  it('acepta partes en 0 si la suma cuadra', () => {
    expect(validarRepartoManual(100, [{ usuarioId: 'A', valorCop: 100 }, { usuarioId: 'B', valorCop: 0 }], miembros)).toBeNull();
  });

  it('rechaza si no suma el total', () => {
    expect(validarRepartoManual(100, [{ usuarioId: 'A', valorCop: 70 }, { usuarioId: 'B', valorCop: 20 }], miembros)).toEqual({
      tipo: 'SUMA_DISTINTA',
      suma: 90,
      total: 100,
    });
  });

  it('rechaza usuarios repetidos, no miembros, valores inválidos y la lista vacía', () => {
    expect(validarRepartoManual(100, [{ usuarioId: 'A', valorCop: 50 }, { usuarioId: 'A', valorCop: 50 }], miembros)?.tipo).toBe('REPETIDO');
    expect(validarRepartoManual(100, [{ usuarioId: 'Z', valorCop: 100 }], miembros)?.tipo).toBe('NO_ES_MIEMBRO');
    expect(validarRepartoManual(100, [{ usuarioId: 'A', valorCop: 100.5 }], miembros)?.tipo).toBe('VALOR_INVALIDO');
    expect(validarRepartoManual(100, [{ usuarioId: 'A', valorCop: -1 }, { usuarioId: 'B', valorCop: 101 }], miembros)?.tipo).toBe('VALOR_INVALIDO');
    expect(validarRepartoManual(100, [], miembros)?.tipo).toBe('VACIO');
  });
});
