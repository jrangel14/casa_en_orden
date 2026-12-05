import type { MensajeCorreo, ProveedorCorreo } from './tipos.js';

export const URL_BREVO = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 10_000;

/** Correo transaccional con la API de Brevo (D-53). La clave va en el encabezado `api-key`, nunca en logs. */
export function crearCorreoBrevo(config: { apiKey: string; remitente: string; remitenteNombre: string }): ProveedorCorreo {
  return {
    nombre: 'brevo',
    async enviar(m: MensajeCorreo) {
      const respuesta = await fetch(URL_BREVO, {
        method: 'POST',
        headers: { 'api-key': config.apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: config.remitente, name: config.remitenteNombre },
          to: [{ email: m.para, ...(m.nombre && { name: m.nombre }) }],
          subject: m.asunto,
          textContent: m.texto,
          htmlContent: m.html,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!respuesta.ok) {
        // El cuerpo de error de Brevo trae { code, message } (sin datos del destinatario).
        const detalle = (await respuesta.text().catch(() => '')).slice(0, 300);
        throw new Error(`Brevo respondió ${respuesta.status}: ${detalle}`);
      }
    },
  };
}
