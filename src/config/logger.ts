import { pino } from 'pino';
import { env } from './env.js';

const desarrollo = env.NODE_ENV === 'development';

export const logger = pino({
  // En pruebas automáticas, en silencio (los errores se ven en el resultado de cada prueba).
  level: env.NODE_ENV === 'production' ? 'info' : env.NODE_ENV === 'test' ? 'silent' : 'debug',
  // Nunca escribir credenciales ni tokens en los logs.
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', '*.contrasena', '*.refreshToken', '*.accessToken'],
    censor: '[OCULTO]',
  },
  // En desarrollo, líneas legibles ("12:40:20 INFO: POST /api/v1/auth/login → 401 (324 ms)").
  // En producción y en pruebas, JSON (lo que esperan el hosting y las herramientas de logs).
  ...(desarrollo && {
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname,req,res,responseTime' },
    },
  }),
});
