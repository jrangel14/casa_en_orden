import { pino } from 'pino';
import { env } from './env.js';

const desarrollo = env.NODE_ENV === 'development';

/** Campos que nunca se escriben en los logs (se exporta para probarlo). */
export const REDACT = {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    '*.contrasena',
    '*.refreshToken',
    '*.accessToken',
    'err.sql',
    'err.parameters',
    'err.parent',
    'err.original',
    'err.fields',
    'err.errors',
    'err.value',
  ],
  censor: '[OCULTO]',
};

export const logger = pino({
  // En pruebas automáticas, en silencio (los errores se ven en el resultado de cada prueba).
  level: env.NODE_ENV === 'production' ? 'info' : env.NODE_ENV === 'test' ? 'silent' : 'debug',
  // Nunca escribir credenciales, tokens ni datos personales en los logs. Los errores de Sequelize traen el
  // SQL con valores, los parámetros y el detalle de Postgres (p. ej. "Key (correo)=(x@y.com) already exists"):
  // se ocultan y quedan el mensaje, el nombre, el código y la pila.
  redact: REDACT,
  // En desarrollo, líneas legibles ("12:40:20 INFO: POST /api/v1/auth/login → 401 (324 ms)").
  // En producción y en pruebas, JSON (lo que esperan el hosting y las herramientas de logs).
  ...(desarrollo && {
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname,req,res,responseTime' },
    },
  }),
});
