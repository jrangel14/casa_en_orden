import { Router } from 'express';
import { saldosController as c } from '../controllers/saldos.controller.js';
import { autorizar } from '../middlewares/autorizar.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { hogarParams } from '../schemas/hogares.schema.js';
import { saldoMensualQuery } from '../schemas/liquidaciones.schema.js';

// Montado en /hogares/:hogarId/saldos (dentro del router de hogares, que ya aplica `autenticar`).
const router = Router({ mergeParams: true });

router.get('/', autorizar('liquidaciones.ver'), validate({ params: hogarParams }), c.obtener);
router.get('/mensual', autorizar('liquidaciones.ver'), validate({ params: hogarParams, query: saldoMensualQuery }), c.mensual);

export default router;
