import { z } from 'zod';

/** Tope de cualquier monto en pesos (gastos, repartos, liquidaciones). */
export const VALOR_MAXIMO_COP = 100_000_000;
export const FECHA_MINIMA = '2020-01-01';

/** Monto en pesos enteros, > 0 y <= 100.000.000. */
export const valorCopSchema = z.number().int('El valor debe ser un entero en pesos').positive().max(VALOR_MAXIMO_COP);

/** 'AAAA-MM-DD' que exista en el calendario (rechaza 2026-02-30) y no sea anterior a 2020-01-01. */
export const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((f) => {
    const [a, m, d] = f.split('-').map(Number);
    const dt = new Date(Date.UTC(a!, m! - 1, d!));
    return dt.getUTCFullYear() === a && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
  }, 'La fecha no existe')
  .refine((f) => f >= FECHA_MINIMA, `La fecha no puede ser anterior a ${FECHA_MINIMA}`);

/** 'AAAA-MM' desde 2020-01. */
export const periodoSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El periodo debe tener el formato AAAA-MM')
  .refine((p) => p >= FECHA_MINIMA.slice(0, 7), `El periodo no puede ser anterior a ${FECHA_MINIMA.slice(0, 7)}`);

/** Texto opcional recortado; '' → null; undefined se conserva (para distinguir "no enviado" en PATCH). */
export const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));

/** Paginación común: pagina (1) y limite (20, máx. 100). */
export const paginacionSchema = {
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
};
