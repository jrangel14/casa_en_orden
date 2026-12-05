import { z } from 'zod';

// Confirmar con la contraseña actual (mismo tope que el login: 128 caracteres).
export const eliminarCuentaSchema = z.strictObject({
  contrasena: z.string().min(1, 'La contraseña es obligatoria').max(128),
});

export type EliminarCuentaEntrada = z.infer<typeof eliminarCuentaSchema>;
