import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { validate } from '../middlewares/validate.middleware.js';
import { autenticar } from '../middlewares/autenticar.middleware.js';
import { limitarPeticionesAuth } from '../middlewares/limitar-peticiones.middleware.js';
import {
  loginSchema,
  olvideContrasenaSchema,
  refreshTokenSchema,
  registroSchema,
  restablecerContrasenaSchema,
  verificarCorreoSchema,
} from '../schemas/auth.schema.js';

const router = Router();

// El límite va antes de validar: también cuentan las peticiones con datos inválidos.
router.post('/registro', limitarPeticionesAuth(), validate({ body: registroSchema }), authController.registro);
router.post('/login', limitarPeticionesAuth(), validate({ body: loginSchema }), authController.login);
router.post('/refresh', limitarPeticionesAuth(), validate({ body: refreshTokenSchema }), authController.refresh);
router.post('/logout', validate({ body: refreshTokenSchema }), authController.logout);
router.post('/logout-todo', autenticar, authController.logoutTodo);
router.get('/yo', autenticar, authController.yo);

// Códigos de 6 dígitos (D-52): límite por IP en cada ruta, además del límite por cuenta y los 5 intentos por código.
router.post('/verificar-correo', autenticar, limitarPeticionesAuth(), validate({ body: verificarCorreoSchema }), authController.verificarCorreo);
router.post('/reenviar-verificacion', autenticar, limitarPeticionesAuth(), authController.reenviarVerificacion);
router.post('/olvide-contrasena', limitarPeticionesAuth(), validate({ body: olvideContrasenaSchema }), authController.olvideContrasena);
router.post(
  '/restablecer-contrasena',
  limitarPeticionesAuth(),
  validate({ body: restablecerContrasenaSchema }),
  authController.restablecerContrasena,
);

export default router;
