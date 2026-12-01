import argon2 from 'argon2';

// argon2id con los parámetros recomendados por OWASP (19 MiB, 2 iteraciones, 1 hilo).
const OPCIONES = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashearContrasena(contrasena: string): Promise<string> {
  return argon2.hash(contrasena, OPCIONES);
}

export function verificarContrasena(hash: string, contrasena: string): Promise<boolean> {
  return argon2.verify(hash, contrasena);
}

// Hash de relleno: cuando el correo no existe se verifica contra él igual, para que la respuesta
// tarde lo mismo y no revele qué correos están registrados.
let hashRelleno: Promise<string> | undefined;

export async function simularVerificacion(contrasena: string): Promise<void> {
  hashRelleno ??= hashearContrasena('contrasena-de-relleno-no-valida');
  await argon2.verify(await hashRelleno, contrasena);
}
