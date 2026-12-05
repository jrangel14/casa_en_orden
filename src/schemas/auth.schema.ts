import { z } from 'zod';

// Todos los esquemas son estrictos (z.strictObject): un campo que no esté definido responde 400.

// Correo siempre en minúsculas (la base lo exige con un CHECK).
const correo = z.string().trim().toLowerCase().max(255).pipe(z.email('Correo inválido'));

// Tope de 128 caracteres: argon2 acepta cualquier largo y un texto enorme sería un ataque de CPU.
const contrasenaNueva = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(128, 'La contraseña no puede superar 128 caracteres')
  // \p{L} acepta cualquier letra, incluidas ñ y tildes.
  .regex(/\p{L}/u, 'La contraseña debe tener al menos una letra')
  .regex(/\d/, 'La contraseña debe tener al menos un número');

export const registroSchema = z.strictObject({
  correo,
  contrasena: contrasenaNueva,
  nombres: z.string().trim().min(1, 'Los nombres son obligatorios').max(80),
  apellidos: z
    .string()
    .trim()
    .max(80)
    .nullish()
    .transform((v) => v || null),
  // Ley 1581: aceptación expresa de la política de tratamiento de datos (se guarda la versión y la fecha).
  aceptaPoliticaDatos: z.literal(true, { error: 'Debes aceptar la política de tratamiento de datos' }),
});

export const loginSchema = z.strictObject({
  correo,
  // En login no se exige el mínimo: una regla nueva no debe dejar fuera a cuentas antiguas.
  contrasena: z.string().min(1, 'La contraseña es obligatoria').max(128),
});

// 48 bytes aleatorios en base64url = exactamente 64 caracteres [A-Za-z0-9_-].
export const refreshTokenSchema = z.strictObject({
  refreshToken: z.string().trim().regex(/^[A-Za-z0-9_-]{64}$/, 'refreshToken inválido'),
});

// Código de 6 dígitos (verificar correo y recuperar contraseña, D-52).
const codigo = z.string().trim().regex(/^\d{6}$/, 'El código debe tener 6 dígitos');

export const verificarCorreoSchema = z.strictObject({ codigo });
export const olvideContrasenaSchema = z.strictObject({ correo });
export const restablecerContrasenaSchema = z.strictObject({ correo, codigo, contrasenaNueva });

export type RegistroEntrada = z.infer<typeof registroSchema>;
export type VerificarCorreoEntrada = z.infer<typeof verificarCorreoSchema>;
export type OlvideContrasenaEntrada = z.infer<typeof olvideContrasenaSchema>;
export type RestablecerContrasenaEntrada = z.infer<typeof restablecerContrasenaSchema>;
export type LoginEntrada = z.infer<typeof loginSchema>;
export type RefreshTokenEntrada = z.infer<typeof refreshTokenSchema>;
