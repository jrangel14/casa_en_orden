import { Router } from 'express';
import { saludController } from '../controllers/salud.controller.js';

const router = Router();

router.get('/', saludController.obtener);

export default router;
