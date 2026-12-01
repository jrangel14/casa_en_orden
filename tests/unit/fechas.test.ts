import { describe, expect, it } from 'vitest';
import {
  diasEntre,
  fechaVencimiento,
  hoyEnZona,
  mesesEntre,
  parsearPeriodo,
  primerDiaDelPeriodo,
  sumarMeses,
  zonaValida,
} from '../../src/utils/fechas.js';

describe('fechaVencimiento', () => {
  it.each([
    [2026, 2, 31, '2026-02-28'],
    [2028, 2, 31, '2028-02-29'], // bisiesto
    [2026, 4, 31, '2026-04-30'],
    [2026, 3, 20, '2026-03-20'],
  ])('%i-%i día %i → %s', (anio, mes, dia, esperado) => {
    expect(fechaVencimiento({ anio, mes }, dia)).toBe(esperado);
  });
});

describe('diasEntre', () => {
  it('cuenta días de calendario, negativo si ya pasó y cruzando el año', () => {
    expect(diasEntre('2026-03-15', '2026-03-20')).toBe(5);
    expect(diasEntre('2026-03-23', '2026-03-20')).toBe(-3);
    expect(diasEntre('2026-12-30', '2027-01-02')).toBe(3);
  });
});

describe('hoyEnZona', () => {
  it('a las 03:00 UTC en Bogotá todavía es el día anterior', () => {
    const ahora = new Date('2026-12-01T03:00:00Z');
    expect(hoyEnZona('America/Bogota', ahora)).toBe('2026-11-30');
    expect(hoyEnZona('UTC', ahora)).toBe('2026-12-01');
  });

  it('una zona inválida cae en America/Bogota', () => {
    expect(zonaValida('Marte/Olympus')).toBe('America/Bogota');
    expect(zonaValida(null)).toBe('America/Bogota');
  });
});

describe('periodos', () => {
  it('primer día del periodo y periodo inválido', () => {
    expect(primerDiaDelPeriodo(parsearPeriodo('2026-02'))).toBe('2026-02-01');
    expect(() => parsearPeriodo('2026-13')).toThrow(RangeError);
  });
});

describe('sumarMeses y mesesEntre', () => {
  it('suma y resta meses cruzando años', () => {
    expect(sumarMeses('2026-12', -5)).toBe('2026-07');
    expect(sumarMeses('2026-02', -3)).toBe('2025-11');
    expect(sumarMeses('2026-11', 2)).toBe('2027-01');
  });
  it('cuenta meses con ambos extremos incluidos', () => {
    expect(mesesEntre('2026-07', '2026-12')).toBe(6);
    expect(mesesEntre('2025-01', '2026-12')).toBe(24);
    expect(mesesEntre('2026-12', '2026-11')).toBe(0);
  });
});
