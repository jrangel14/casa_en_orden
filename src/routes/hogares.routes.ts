import { Router } from 'express';
import { hogaresController as c } from '../controllers/hogares.controller.js';
import { autenticar } from '../middlewares/autenticar.middleware.js';
import { autorizar } from '../middlewares/autorizar.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { limitarPeticionesAuth as limitar } from '../middlewares/limitar-peticiones.middleware.js';
import categoriasRoutes from './categorias.routes.js';
import serviciosRoutes from './servicios.routes.js';
import gastosRoutes from './gastos.routes.js';
import saldosRoutes from './saldos.routes.js';
import panelRoutes from './panel.routes.js';
import liquidacionesRoutes from './liquidaciones.routes.js';
import {
  crearHogarSchema,
  crearInvitacionSchema,
  editarHogarSchema,
  editarMiembroSchema,
  transferirPropiedadSchema,
  hogarParams,
  invitacionParams,
  miembroParams,
  unirseSchema,
} from '../schemas/hogares.schema.js';

// ---- /hogares ----
const router = Router();
router.use(autenticar);

// Límite por IP en las rutas que crean datos o prueban códigos (además de los cupos por usuario/hogar).
router.post('/', limitar(), validate({ body: crearHogarSchema }), c.crear);
router.get('/', c.listar);
// Sin hogarId en la URL: el hogar sale de la invitación.
router.post('/unirse', limitar(), validate({ body: unirseSchema }), c.unirse);

// ---- /hogares/:hogarId ----
// mergeParams: el sub-router ve :hogarId. `autorizar` valida el uuid, la membresía y el permiso en CADA
// petición, y pone req.hogarId. `validate` revisa además que no lleguen parámetros de más.
const hogar = Router({ mergeParams: true });
router.use('/:hogarId', hogar);

const soloHogar = validate({ params: hogarParams });

hogar.get('/', autorizar('hogar.ver'), soloHogar, c.obtener);
hogar.patch('/', autorizar('hogar.editar'), validate({ params: hogarParams, body: editarHogarSchema }), c.editar);
// Cualquier miembro activo tiene hogar.ver; el service impide que salga el propietario.
hogar.post('/salir', autorizar('hogar.ver'), soloHogar, c.salir);

hogar.post(
  '/invitaciones',
  limitar(),
  autorizar('miembros.invitar'),
  validate({ params: hogarParams, body: crearInvitacionSchema }),
  c.crearInvitacion,
);
hogar.get('/invitaciones', autorizar('miembros.invitar'), soloHogar, c.listarInvitaciones);
hogar.delete(
  '/invitaciones/:invitacionId',
  autorizar('miembros.invitar'),
  validate({ params: invitacionParams }),
  c.revocarInvitacion,
);

hogar.patch(
  '/miembros/:usuarioId',
  autorizar('miembros.gestionar'),
  validate({ params: miembroParams, body: editarMiembroSchema }),
  c.editarMiembro,
);
hogar.delete('/miembros/:usuarioId', autorizar('miembros.gestionar'), validate({ params: miembroParams }), c.retirarMiembro);
// miembros.gestionar lo tienen PROPIETARIO y ADMINISTRADOR; el service exige además ser el PROPIETARIO.
hogar.post(
  '/transferir-propiedad',
  autorizar('miembros.gestionar'),
  validate({ params: hogarParams, body: transferirPropiedadSchema }),
  c.transferirPropiedad,
);

// Submódulos del hogar (cada uno con su propio `autorizar` por ruta).
hogar.use('/categorias', categoriasRoutes);
hogar.use('/servicios-recurrentes', serviciosRoutes);
hogar.use('/gastos', gastosRoutes);
hogar.use('/saldos', saldosRoutes);
hogar.use('/liquidaciones', liquidacionesRoutes);
hogar.use('/panel', panelRoutes);

export default router;
