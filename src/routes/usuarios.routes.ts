import { Router } from 'express';
import { usuariosController as c } from '../controllers/usuarios.controller.js';
import { autenticar } from '../middlewares/autenticar.middleware.js';
import { limitarPeticionesAuth } from '../middlewares/limitar-peticiones.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { eliminarCuentaSchema } from '../schemas/usuarios.schema.js';

// Cuenta del usuario autenticado (/api/v1/usuarios/yo).
const router = Router();
router.use(autenticar);

// Pide la contraseña: lleva el mismo límite por IP que el login, además del bloqueo por intentos.
router.delete('/yo', limitarPeticionesAuth(), validate({ body: eliminarCuentaSchema }), c.eliminarCuenta);
router.get('/yo/datos', c.exportarDatos);

export default router;
