/** Funciones puras para leer la configuración (sin importar env.ts, para poder probarlas solas). */

type Entorno = 'development' | 'test' | 'production';

/** Orígenes web permitidos fuera de producción si CORS_ORIGENES no se define: Expo web y la propia API. */
export const ORIGENES_DESARROLLO = ['http://localhost:8081', 'http://localhost:19006', 'http://localhost:3000'];

/**
 * Lee CORS_ORIGENES ("https://a.com,https://b.com"). Cada valor debe ser un origen exacto
 * (esquema + host + puerto opcional, sin ruta ni "/" final). Sin definir: en producción, ninguno
 * (la app nativa no envía Origin); en desarrollo y pruebas, los de ORIGENES_DESARROLLO.
 * Definida pero vacía (""): ninguno, en cualquier entorno. Lanza un Error con el valor inválido.
 */
export function leerOrigenes(valor: string | undefined, entorno: Entorno): string[] {
  if (valor === undefined) return entorno === 'production' ? [] : [...ORIGENES_DESARROLLO];
  const origenes = valor
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  for (const o of origenes) {
    let url: URL;
    try {
      url = new URL(o);
    } catch {
      throw new Error(`"${o}" no es un origen válido (ej.: https://app.ejemplo.com)`);
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== o) {
      throw new Error(`"${o}" no es un origen válido: solo esquema, host y puerto, sin ruta ni "/" final`);
    }
  }
  return [...new Set(origenes)];
}

/** Saltos de proxy de confianza por defecto: 1 en producción (proxy del hosting), 0 en local. */
export function trustProxyPorDefecto(entorno: Entorno): number {
  return entorno === 'production' ? 1 : 0;
}

export type ConfigCorreo = {
  proveedor: 'consola' | 'brevo';
  brevoApiKey?: string | undefined;
  remitente?: string | undefined;
};

/**
 * Reglas del proveedor de correo (D-53): con "brevo" son obligatorias BREVO_API_KEY y CORREO_REMITENTE;
 * en producción solo se acepta "brevo" (con "consola" los códigos irían al log y nadie los recibiría).
 * Devuelve los errores por variable (vacío = válido).
 */
export function erroresConfigCorreo(c: ConfigCorreo, entorno: Entorno): Record<string, string[]> {
  const errores: Record<string, string[]> = {};
  if (entorno === 'production' && c.proveedor !== 'brevo') {
    errores.CORREO_PROVEEDOR = ['En producción CORREO_PROVEEDOR debe ser "brevo"'];
  }
  if (c.proveedor === 'brevo') {
    if (!c.brevoApiKey) errores.BREVO_API_KEY = ['BREVO_API_KEY es obligatoria con CORREO_PROVEEDOR=brevo'];
    if (!c.remitente) errores.CORREO_REMITENTE = ['CORREO_REMITENTE es obligatoria con CORREO_PROVEEDOR=brevo'];
  }
  return errores;
}
