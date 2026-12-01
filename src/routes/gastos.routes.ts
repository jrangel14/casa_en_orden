import { Router } from 'express';
import { gastosController as c } from '../controllers/gastos.controller.js';
import { autorizar } from '../middlewares/autorizar.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { hogarParams } from '../schemas/hogares.schema.js';
import { crearGastoSchema, editarGastoSchema, gastoParams, listarGastosQuery } from '../schemas/gastos.schema.js';

// Montado en /hogares/:hogarId/gastos (dentro del router de hogares, que ya aplica `autenticar`).
const router = Router({ mergeParams: true });

router.get('/', autorizar('gastos.ver'), validate({ params: hogarParams, query: listarGastosQuery }), c.listar);
router.post('/', autorizar('gastos.crear'), validate({ params: hogarParams, body: crearGastoSchema }), c.crear);
router.get('/:gastoId', autorizar('gastos.ver'), validate({ params: gastoParams }), c.obtener);
// Editar e inactivar: la ruta exige al menos editar_propios; el service decide con puedeEditarGasto
// (editar_todos, o editar_propios + haberlo creado).
router.patch(
  '/:gastoId',
  autorizar('gastos.editar_propios'),
  validate({ params: gastoParams, body: editarGastoSchema }),
  c.editar,
);
router.delete('/:gastoId', autorizar('gastos.editar_propios'), validate({ params: gastoParams }), c.inactivar);

export default router;
