import { z } from 'zod';
import { hogarParams } from './hogares.schema.js';
import { fechaSchema, paginacionSchema, periodoSchema, textoOpcional, valorCopSchema } from './comun.schema.js';

export const MAX_MESES_SALDO_MENSUAL = 24;

export const liquidacionParams = hogarParams.extend({ liquidacionId: z.uuid('liquidacionId inválido') });

// nota VARCHAR(255) en la base.
export const crearLiquidacionSchema = z.strictObject({
  deUsuarioId: z.uuid('deUsuarioId inválido').optional(),
  paraUsuarioId: z.uuid('paraUsuarioId inválido'),
  valorCop: valorCopSchema,
  fechaLiquidacion: fechaSchema.optional(),
  nota: textoOpcional(255),
});

export const listarLiquidacionesQuery = z
  .strictObject({
    desde: fechaSchema.optional(),
    hasta: fechaSchema.optional(),
    usuarioId: z.uuid('usuarioId inválido').optional(),
    ...paginacionSchema,
  })
  .refine((q) => !q.desde || !q.hasta || q.desde <= q.hasta, { message: '"desde" no puede ser posterior a "hasta"', path: ['desde'] });

/** Rango de meses del saldo mensual; el tope de 24 meses se valida en el service (depende del default). */
export const saldoMensualQuery = z
  .strictObject({ desde: periodoSchema.optional(), hasta: periodoSchema.optional() })
  .refine((q) => !q.desde || !q.hasta || q.desde <= q.hasta, { message: '"desde" no puede ser posterior a "hasta"', path: ['desde'] });

export type CrearLiquidacionEntrada = z.infer<typeof crearLiquidacionSchema>;
export type ListarLiquidacionesQuery = z.infer<typeof listarLiquidacionesQuery>;
export type SaldoMensualQuery = z.infer<typeof saldoMensualQuery>;
