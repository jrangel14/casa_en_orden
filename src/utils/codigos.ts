import { randomInt } from 'node:crypto';

/** Sin 0/O ni 1/I para que el código se pueda dictar o copiar a mano sin confusiones. */
export const ALFABETO_INVITACION = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const LARGO_CODIGO_INVITACION = 8;

/** Código de invitación con aleatoriedad criptográfica (32^8 ≈ 1,1 billones de combinaciones). */
export function generarCodigoInvitacion(): string {
  let codigo = '';
  for (let i = 0; i < LARGO_CODIGO_INVITACION; i++) {
    codigo += ALFABETO_INVITACION[randomInt(ALFABETO_INVITACION.length)];
  }
  return codigo;
}

/** Código numérico de un solo uso (verificar correo, recuperar contraseña): 6 dígitos, puede empezar en 0. */
export function generarCodigoNumerico(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}
