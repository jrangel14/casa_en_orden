import { z } from 'zod';
import { ALFABETO_INVITACION, LARGO_CODIGO_INVITACION } from '../utils/codigos.js';

export const ROL = { PROPIETARIO: 1, ADMINISTRADOR: 2, MIEMBRO: 3, LECTOR: 4 } as const;

const modoReparto = z.enum(['IGUAL', 'PERSONALIZADO']);
const nombreHogar = z.string().trim().min(1, 'El nombre es obligatorio').max(80);
// Roles asignables: nunca PROPIETARIO (la base también lo impide en invitaciones).
const rolAsignable = z.literal([ROL.ADMINISTRADOR, ROL.MIEMBRO, ROL.LECTOR], {
  error: 'Rol inválido: usa 2 (ADMINISTRADOR), 3 (MIEMBRO) o 4 (LECTOR)',
});

// ---- params ---- (estrictos: solo los parámetros de la ruta)
export const hogarParams = z.strictObject({ hogarId: z.uuid('hogarId inválido') });
export const miembroParams = hogarParams.extend({ usuarioId: z.uuid('usuarioId inválido') });
export const invitacionParams = hogarParams.extend({ invitacionId: z.uuid('invitacionId inválido') });

// ---- body ----
export const crearHogarSchema = z.strictObject({
  nombre: nombreHogar,
  modoReparto: modoReparto.default('IGUAL'),
});

export const editarHogarSchema = z
  .strictObject({ nombre: nombreHogar.optional(), modoReparto: modoReparto.optional() })
  .refine((d) => d.nombre !== undefined || d.modoReparto !== undefined, 'Envía nombre o modoReparto');

export const crearInvitacionSchema = z.strictObject({
  correo: z.string().trim().toLowerCase().max(255).pipe(z.email('Correo inválido')).optional(),
  rolId: rolAsignable.default(ROL.MIEMBRO),
});

const patronCodigo = new RegExp(`^[${ALFABETO_INVITACION}]{${LARGO_CODIGO_INVITACION}}$`);
export const unirseSchema = z.strictObject({
  // Se acepta en minúsculas o con espacios alrededor; se normaliza antes de validar.
  codigo: z.string().trim().toUpperCase().regex(patronCodigo, 'Código de invitación inválido'),
});

export const editarMiembroSchema = z
  .strictObject({
    rolId: rolAsignable.optional(),
    porcentajeBps: z.number().int().min(0).max(10000).optional(),
  })
  .refine((d) => d.rolId !== undefined || d.porcentajeBps !== undefined, 'Envía rolId o porcentajeBps');

export const transferirPropiedadSchema = z.strictObject({ usuarioId: z.uuid('usuarioId inválido') });

export type ModoReparto = z.infer<typeof modoReparto>;
export type TransferirPropiedadEntrada = z.infer<typeof transferirPropiedadSchema>;
export type CrearHogarEntrada = z.infer<typeof crearHogarSchema>;
export type EditarHogarEntrada = z.infer<typeof editarHogarSchema>;
export type CrearInvitacionEntrada = z.infer<typeof crearInvitacionSchema>;
export type UnirseEntrada = z.infer<typeof unirseSchema>;
export type EditarMiembroEntrada = z.infer<typeof editarMiembroSchema>;
