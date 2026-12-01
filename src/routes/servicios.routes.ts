import { Router } from 'express';
import { serviciosController as c } from '../controllers/servicios.controller.js';
import { autorizar } from '../middlewares/autorizar.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { hogarParams } from '../schemas/hogares.schema.js';
import {
  crearServicioSchema,
  editarServicioSchema,
  listarServiciosQuery,
  servicioParams,
} from '../schemas/servicios.schema.js';

// Montado en /hogares/:hogarId/servicios-recurrentes (dentro del router de hogares, que ya aplica `autenticar`).
const router = Router({ mergeParams: true });

router.get('/', autorizar('gastos.ver'), validate({ params: hogarParams, query: listarServiciosQuery }), c.listar);
router.post('/', autorizar('servicios.gestionar'), validate({ params: hogarParams, body: crearServicioSchema }), c.crear);
router.patch(
  '/:servicioId',
  autorizar('servicios.gestionar'),
  validate({ params: servicioParams, body: editarServicioSchema }),
  c.editar,
);
router.delete('/:servicioId', autorizar('servicios.gestionar'), validate({ params: servicioParams }), c.inactivar);

export default router;
