import { Router } from 'express';
import { liquidacionesController as c } from '../controllers/liquidaciones.controller.js';
import { autorizar } from '../middlewares/autorizar.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { hogarParams } from '../schemas/hogares.schema.js';
import { crearLiquidacionSchema, liquidacionParams, listarLiquidacionesQuery } from '../schemas/liquidaciones.schema.js';

// Montado en /hogares/:hogarId/liquidaciones (dentro del router de hogares, que ya aplica `autenticar`).
const router = Router({ mergeParams: true });

router.get('/', autorizar('liquidaciones.ver'), validate({ params: hogarParams, query: listarLiquidacionesQuery }), c.listar);
router.post('/', autorizar('liquidaciones.crear'), validate({ params: hogarParams, body: crearLiquidacionSchema }), c.crear);
// Anular: la ruta exige al menos liquidaciones.crear (quien pudo registrarla); el service exige
// liquidaciones.eliminar o haberla registrado.
router.delete('/:liquidacionId', autorizar('liquidaciones.crear'), validate({ params: liquidacionParams }), c.anular);

export default router;
