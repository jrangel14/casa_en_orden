/**
 * Columna `estado` (SMALLINT) de todas las tablas: borrado lógico.
 * - Usuario eliminado = INACTIVO. Bloqueado = bloqueado_hasta > now() ('infinity' = indefinido).
 *   Pendiente de verificar = correo_verificado_en IS NULL.
 * - Miembro retirado = INACTIVO + fecha_retiro.
 */
export const ESTADO = { ACTIVO: 1, INACTIVO: -1 } as const;

export type Estado = (typeof ESTADO)[keyof typeof ESTADO];
