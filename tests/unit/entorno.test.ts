import { describe, expect, it } from 'vitest';
import { leerOrigenes, ORIGENES_DESARROLLO, trustProxyPorDefecto } from '../../src/utils/entorno.js';

describe('leerOrigenes (CORS_ORIGENES)', () => {
  it('sin definir: ninguno en producción; localhost y Expo web en desarrollo y pruebas', () => {
    expect(leerOrigenes(undefined, 'production')).toEqual([]);
    expect(leerOrigenes(undefined, 'development')).toEqual(ORIGENES_DESARROLLO);
    expect(leerOrigenes(undefined, 'test')).toEqual(ORIGENES_DESARROLLO);
  });

  it('lista separada por comas, con espacios, vacíos y repetidos', () => {
    expect(leerOrigenes(' https://a.com , https://b.com:8443,,https://a.com ', 'production')).toEqual(['https://a.com', 'https://b.com:8443']);
  });

  it('definida pero vacía → ninguno, también en desarrollo', () => {
    expect(leerOrigenes('', 'development')).toEqual([]);
  });

  it('rechaza "*", rutas, "/" final y esquemas que no son http(s)', () => {
    for (const malo of ['*', 'https://a.com/', 'https://a.com/app', 'a.com', 'ftp://a.com']) {
      expect(() => leerOrigenes(malo, 'production'), malo).toThrow(/no es un origen válido/);
    }
  });
});

describe('trustProxyPorDefecto', () => {
  it('1 en producción (proxy de Railway), 0 en local', () => {
    expect(trustProxyPorDefecto('production')).toBe(1);
    expect(trustProxyPorDefecto('development')).toBe(0);
    expect(trustProxyPorDefecto('test')).toBe(0);
  });
});
