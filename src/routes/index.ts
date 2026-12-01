import { Router } from 'express';
import saludRoutes from './salud.routes.js';
import authRoutes from './auth.routes.js';
import hogaresRoutes from './hogares.routes.js';

// Aquí se montan todos los módulos bajo /api/v1
const router = Router();

router.use('/salud', saludRoutes);
router.use('/auth', authRoutes);
// Incluye los submódulos del hogar: categorías, servicios recurrentes y gastos.
router.use('/hogares', hogaresRoutes);

export default router;
