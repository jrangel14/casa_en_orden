import { z } from 'zod';
import { hogarParams } from './hogares.schema.js';

// Largos acordes a la base: nombre VARCHAR(60), icono VARCHAR(40).
const nombre = z.string().trim().min(1, 'El nombre es obligatorio').max(60);
const icono = z
  .string()
  .trim()
  .max(40)
  .nullish()
  .transform((v) => v || null);

export const categoriaParams = hogarParams.extend({ categoriaId: z.uuid('categoriaId inválido') });

export const crearCategoriaSchema = z.strictObject({
  nombre,
  tipo: z.enum(['SERVICIO', 'MERCADO', 'OTRO']),
  icono,
});

// El tipo NO se edita: cambiarlo alteraría los reportes históricos por tipo.
export const editarCategoriaSchema = z
  .strictObject({ nombre: nombre.optional(), icono })
  .refine((d) => d.nombre !== undefined || d.icono !== undefined, 'Envía nombre o icono');

export type CrearCategoriaEntrada = z.infer<typeof crearCategoriaSchema>;
export type EditarCategoriaEntrada = z.infer<typeof editarCategoriaSchema>;
