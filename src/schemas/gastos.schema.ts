import { z } from 'zod';
import { hogarParams } from './hogares.schema.js';

export const VALOR_MAXIMO_COP = 100_000_000;
export const FECHA_MINIMA = '2020-01-01';

/** 'AAAA-MM-DD' que exista en el calendario (rechaza 2026-02-30) y no sea anterior a 2020-01-01. */
const fecha = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener el formato AAAA-MM-DD')
  .refine((f) => {
    const [a, m, d] = f.split('-').map(Number);
    const dt = new Date(Date.UTC(a!, m! - 1, d!));
    return dt.getUTCFullYear() === a && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
  }, 'La fecha no existe')
  .refine((f) => f >= FECHA_MINIMA, `La fecha no puede ser anterior a ${FECHA_MINIMA}`);

const periodo = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El periodo debe tener el formato AAAA-MM')
  .refine((p) => p >= FECHA_MINIMA.slice(0, 7), `El periodo no puede ser anterior a ${FECHA_MINIMA.slice(0, 7)}`);

// Pesos enteros (nunca float). Largos acordes a la base: comercio VARCHAR(80), nota VARCHAR(500).
const valorCop = z.number().int('El valor debe ser un entero en pesos').positive().max(VALOR_MAXIMO_COP);
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));

const parteReparto = z.strictObject({
  usuarioId: z.uuid('usuarioId inválido'),
  valorCop: z.number().int().min(0).max(VALOR_MAXIMO_COP),
});
const reparto = z.array(parteReparto).min(1, 'El reparto no puede estar vacío').max(50);

export const gastoParams = hogarParams.extend({ gastoId: z.uuid('gastoId inválido') });

export const crearGastoSchema = z.strictObject({
  categoriaId: z.uuid('categoriaId inválido'),
  valorCop,
  fechaGasto: fecha,
  periodo: periodo.optional(),
  pagadoPorId: z.uuid('pagadoPorId inválido').optional(),
  servicioRecurrenteId: z.uuid('servicioRecurrenteId inválido').optional(),
  comercio: textoOpcional(80),
  nota: textoOpcional(500),
  reparto: reparto.optional(),
});

// Todos opcionales. null en servicioRecurrenteId, comercio o nota los quita.
export const editarGastoSchema = z
  .strictObject({
    categoriaId: z.uuid('categoriaId inválido').optional(),
    valorCop: valorCop.optional(),
    fechaGasto: fecha.optional(),
    periodo: periodo.optional(),
    pagadoPorId: z.uuid('pagadoPorId inválido').optional(),
    servicioRecurrenteId: z.uuid('servicioRecurrenteId inválido').nullable().optional(),
    comercio: textoOpcional(80),
    nota: textoOpcional(500),
    reparto: reparto.optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), 'Envía al menos un campo');

export const listarGastosQuery = z.strictObject({
  periodo: periodo.optional(),
  categoriaId: z.uuid('categoriaId inválido').optional(),
  tipo: z.enum(['SERVICIO', 'MERCADO', 'OTRO']).optional(),
  pagadoPorId: z.uuid('pagadoPorId inválido').optional(),
  servicioRecurrenteId: z.uuid('servicioRecurrenteId inválido').optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

export type CrearGastoEntrada = z.infer<typeof crearGastoSchema>;
export type EditarGastoEntrada = z.infer<typeof editarGastoSchema>;
export type ListarGastosQuery = z.infer<typeof listarGastosQuery>;
