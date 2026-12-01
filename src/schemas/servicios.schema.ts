import { z } from 'zod';
import { hogarParams } from './hogares.schema.js';

// Largos acordes a la base: nombre y proveedor VARCHAR(80); días SMALLINT con CHECK 1–31 y 0–15.
const nombre = z.string().trim().min(1, 'El nombre es obligatorio').max(80);
const proveedor = z
  .string()
  .trim()
  .max(80)
  .nullish()
  .transform((v) => v || null);
const diaVencimiento = z.number().int().min(1).max(31);
const diasRecordatorio = z.number().int().min(0).max(15);

export const servicioParams = hogarParams.extend({ servicioId: z.uuid('servicioId inválido') });

export const listarServiciosQuery = z.strictObject({
  periodo: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El periodo debe tener el formato AAAA-MM')
    .optional(),
});

export const crearServicioSchema = z.strictObject({
  categoriaId: z.uuid('categoriaId inválido'),
  nombre,
  proveedor,
  diaVencimiento,
  diasRecordatorio: diasRecordatorio.default(3),
});

export const editarServicioSchema = z
  .strictObject({
    categoriaId: z.uuid('categoriaId inválido').optional(),
    nombre: nombre.optional(),
    proveedor,
    diaVencimiento: diaVencimiento.optional(),
    diasRecordatorio: diasRecordatorio.optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), 'Envía al menos un campo');

export type ListarServiciosQuery = z.infer<typeof listarServiciosQuery>;
export type CrearServicioEntrada = z.infer<typeof crearServicioSchema>;
export type EditarServicioEntrada = z.infer<typeof editarServicioSchema>;
