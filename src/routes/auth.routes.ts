import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { validate } from '../middlewares/validate.middleware.js';
import { autenticar } from '../middlewares/autenticar.middleware.js';
import { limitarPeticionesAuth } from '../middlewares/limitar-peticiones.middleware.js';
import { loginSchema, refreshTokenSchema, registroSchema } from '../schemas/auth.schema.js';

const router = Router();

// El límite va antes de validar: también cuentan las peticiones con datos inválidos.
router.post('/registro', limitarPeticionesAuth(), validate({ body: registroSchema }), authController.registro);
router.post('/login', limitarPeticionesAuth(), validate({ body: loginSchema }), authController.login);
router.post('/refresh', limitarPeticionesAuth(), validate({ body: refreshTokenSchema }), authController.refresh);
router.post('/logout', validate({ body: refreshTokenSchema }), authController.logout);
router.post('/logout-todo', autenticar, authController.logoutTodo);
router.get('/yo', autenticar, authController.yo);

export default router;
