import { z } from 'zod';
import { leerOrigenes, trustProxyPorDefecto } from '../utils/entorno.js';

const esquema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Railway (y cualquier hosting) asigna PORT; en local, 3000.
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DB_HOST: z.string().min(1, 'DB_HOST es obligatoria'),
  DB_PORT: z.coerce.number().default(6543),
  DB_NAME: z.string().min(1).default('postgres'),
  DB_USER: z.string().min(1, 'DB_USER es obligatoria'),
  DB_PASSWORD: z.string().min(1, 'DB_PASSWORD es obligatoria'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET debe tener al menos 32 caracteres'),
  JWT_ACCESS_EXPIRES: z
    .string()
    .regex(/^\d+[smhd]$/, 'JWT_ACCESS_EXPIRES debe ser como 15m, 1h o 7d')
    .default('15m'),
  JWT_REFRESH_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  // Clave del HMAC-SHA256 con que se guardan los refresh tokens. Cambiarla invalida todas las sesiones.
  REFRESH_TOKEN_SECRET: z.string().min(32, 'REFRESH_TOKEN_SECRET debe tener al menos 32 caracteres'),
  // Segundos tras una rotación en que reusar el token viejo se trata como petición concurrente, no como robo.
  REFRESH_GRACIA_SEG: z.coerce.number().int().min(0).max(300).default(30),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
  AUTH_RATE_LIMIT_VENTANA_MIN: z.coerce.number().int().min(1).default(15),
  // Cupos: hogares donde el usuario es PROPIETARIO activo, y membresías activas al unirse con código.
  MAX_HOGARES_PROPIOS: z.coerce.number().int().min(1).default(3),
  MAX_MEMBRESIAS_POR_USUARIO: z.coerce.number().int().min(1).default(10),
  // Cupos por hogar (activos).
  MAX_CATEGORIAS_POR_HOGAR: z.coerce.number().int().min(1).default(50),
  MAX_SERVICIOS_POR_HOGAR: z.coerce.number().int().min(1).default(20),
  // Saltos de proxy de confianza para tomar la IP de X-Forwarded-For. Por defecto: 1 en producción (proxy de
  // Railway), 0 en local (sin proxy: se ignora el encabezado).
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).optional(),
  // Registrar cada consulta SQL (solo fuera de producción). "true" / "false".
  LOG_SQL: z.stringbool().default(false),
  // Orígenes web permitidos, separados por comas (ver utils/entorno.ts). Las peticiones sin Origin (app nativa) siempre pasan.
  CORS_ORIGENES: z.string().optional(),
  // Versión vigente de la política de tratamiento de datos (Ley 1581): se guarda con la fecha al registrarse.
  POLITICA_DATOS_VERSION: z.string().trim().min(1).max(20).default('2026-12'),
});

const resultado = esquema.safeParse(process.env);

if (!resultado.success) {
  console.error('Variables de entorno inválidas:', z.flattenError(resultado.error).fieldErrors);
  process.exit(1);
}

let corsOrigenes: string[];
try {
  corsOrigenes = leerOrigenes(resultado.data.CORS_ORIGENES, resultado.data.NODE_ENV);
} catch (error) {
  console.error('Variables de entorno inválidas:', { CORS_ORIGENES: [(error as Error).message] });
  process.exit(1);
}

export const env = {
  ...resultado.data,
  TRUST_PROXY: resultado.data.TRUST_PROXY ?? trustProxyPorDefecto(resultado.data.NODE_ENV),
  CORS_ORIGENES: corsOrigenes,
};
