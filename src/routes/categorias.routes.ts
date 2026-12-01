import { Router } from 'express';
import { categoriasController as c } from '../controllers/categorias.controller.js';
import { autorizar } from '../middlewares/autorizar.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { hogarParams } from '../schemas/hogares.schema.js';
import { categoriaParams, crearCategoriaSchema, editarCategoriaSchema } from '../schemas/categorias.schema.js';

// Montado en /hogares/:hogarId/categorias (dentro del router de hogares, que ya aplica `autenticar`).
const router = Router({ mergeParams: true });

router.get('/', autorizar('gastos.ver'), validate({ params: hogarParams }), c.listar);
router.post('/', autorizar('categorias.gestionar'), validate({ params: hogarParams, body: crearCategoriaSchema }), c.crear);
router.patch(
  '/:categoriaId',
  autorizar('categorias.gestionar'),
  validate({ params: categoriaParams, body: editarCategoriaSchema }),
  c.editar,
);
router.delete('/:categoriaId', autorizar('categorias.gestionar'), validate({ params: categoriaParams }), c.inactivar);

export default router;
