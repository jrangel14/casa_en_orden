import { z } from 'zod';
import { hogarParams } from './hogares.schema.js';
import {
  fechaSchema as fecha,
  paginacionSchema,
  periodoSchema as periodo,
  textoOpcional,
  VALOR_MAXIMO_COP,
  valorCopSchema as valorCop,
} from './comun.schema.js';

// Largos acordes a la base: comercio VARCHAR(80), nota VARCHAR(500).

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
  ...paginacionSchema,
});

export type CrearGastoEntrada = z.infer<typeof crearGastoSchema>;
export type EditarGastoEntrada = z.infer<typeof editarGastoSchema>;
export type ListarGastosQuery = z.infer<typeof listarGastosQuery>;
