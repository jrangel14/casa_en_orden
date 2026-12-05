import { env } from '../config/env.js';
import { crearCorreoBrevo } from '../integrations/correo/brevo.js';
import { correoConsola } from '../integrations/correo/consola.js';
import { correoMemoria } from '../integrations/correo/memoria.js';
import type { ProveedorCorreo } from '../integrations/correo/tipos.js';
import { correoRecuperacion, correoVerificacion, type Correo } from '../utils/plantillas-correo.js';

/**
 * Proveedor según CORREO_PROVEEDOR. En pruebas SIEMPRE el buzón en memoria (nunca correos reales): con
 * NODE_ENV=test o corriendo bajo Vitest (que define VITEST), aunque una prueba simule producción con Brevo.
 */
function elegirProveedor(): ProveedorCorreo {
  if (env.NODE_ENV === 'test' || process.env.VITEST) return correoMemoria;
  if (env.CORREO_PROVEEDOR === 'brevo') {
    // env.ts ya exige la clave y el remitente con "brevo".
    return crearCorreoBrevo({
      apiKey: env.BREVO_API_KEY!,
      remitente: env.CORREO_REMITENTE!,
      remitenteNombre: env.CORREO_REMITENTE_NOMBRE,
    });
  }
  return correoConsola;
}

const proveedor = elegirProveedor();

function enviar(para: string, nombre: string, correo: Correo) {
  return proveedor.enviar({ para, nombre, asunto: correo.asunto, texto: correo.texto, html: correo.html });
}

export const correoService = {
  proveedor: proveedor.nombre,
  enviarCodigoVerificacion: (para: string, nombre: string, codigo: string) => enviar(para, nombre, correoVerificacion(nombre, codigo)),
  enviarCodigoRecuperacion: (para: string, nombre: string, codigo: string) => enviar(para, nombre, correoRecuperacion(nombre, codigo)),
};
