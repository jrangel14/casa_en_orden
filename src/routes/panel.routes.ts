import { Router } from 'express';
import { panelController as c } from '../controllers/panel.controller.js';
import { autorizar } from '../middlewares/autorizar.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { hogarParams } from '../schemas/hogares.schema.js';
import { panelQuery } from '../schemas/panel.schema.js';

// Montado en /hogares/:hogarId/panel (dentro del router de hogares, que ya aplica `autenticar`).
const router = Router({ mergeParams: true });

router.get('/', autorizar('reportes.ver'), validate({ params: hogarParams, query: panelQuery }), c.obtener);

export default router;
