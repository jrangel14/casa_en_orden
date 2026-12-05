import type { MensajeCorreo, ProveedorCorreo } from './tipos.js';

/**
 * Pruebas automáticas: guarda los correos en memoria para leer el código (nunca envía nada).
 * correo.service lo usa SIEMPRE con NODE_ENV=test, aunque esté configurado Brevo.
 */
const enviados: MensajeCorreo[] = [];

export const correoMemoria: ProveedorCorreo = {
  nombre: 'memoria',
  async enviar(m: MensajeCorreo) {
    enviados.push(m);
  },
};

export const buzon = {
  /** Correos enviados a esa dirección, del más antiguo al más reciente. */
  de(para: string): MensajeCorreo[] {
    return enviados.filter((m) => m.para === para);
  },
  /** Código de 6 dígitos del último correo enviado a esa dirección. */
  ultimoCodigo(para: string): string | undefined {
    return this.de(para).at(-1)?.asunto.match(/\b(\d{6})\b/)?.[1];
  },
  /** Espera a que lleguen `cantidad` correos a esa dirección (envíos en segundo plano). */
  async esperar(para: string, cantidad = 1, msMax = 3000): Promise<MensajeCorreo[]> {
    const limite = Date.now() + msMax;
    while (this.de(para).length < cantidad) {
      if (Date.now() > limite) throw new Error(`No llegaron ${cantidad} correo(s) a ${para}`);
      await new Promise((r) => setTimeout(r, 20));
    }
    return this.de(para);
  },
  vaciar() {
    enviados.length = 0;
  },
};
