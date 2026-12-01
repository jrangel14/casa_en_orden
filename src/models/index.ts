// Punto único de entrada de los modelos: importa los 18 y define TODAS las asociaciones.
// Importar siempre desde aquí ('../models/index.js') para que las asociaciones estén registradas.
// Nota: las FKs compuestas (hogar_id, x) de la base se modelan por la columna simple; la base sigue
// garantizando que no se mezclen hogares.
import { Usuario } from './usuario.model.js';
import { Perfil } from './perfil.model.js';
import { Rol } from './rol.model.js';
import { Permiso } from './permiso.model.js';
import { RolPermiso } from './rol-permiso.model.js';
import { Sesion } from './sesion.model.js';
import { TokenVerificacion } from './token-verificacion.model.js';
import { DispositivoPush } from './dispositivo-push.model.js';
import { Hogar } from './hogar.model.js';
import { MiembroHogar } from './miembro-hogar.model.js';
import { InvitacionHogar } from './invitacion-hogar.model.js';
import { Categoria } from './categoria.model.js';
import { ServicioRecurrente } from './servicio-recurrente.model.js';
import { Gasto } from './gasto.model.js';
import { GastoReparto } from './gasto-reparto.model.js';
import { Liquidacion } from './liquidacion.model.js';
import { NotificacionEnviada } from './notificacion-enviada.model.js';
import { Auditoria } from './auditoria.model.js';
// Vistas (solo lectura).
import { VwSaldoMiembro } from './vw-saldo-miembro.model.js';
import { VwPermisoMiembro } from './vw-permiso-miembro.model.js';

// ---- Seguridad ----
Usuario.hasOne(Perfil, { as: 'perfil', foreignKey: 'usuarioId' });
Perfil.belongsTo(Usuario, { as: 'usuario', foreignKey: 'usuarioId' });
Perfil.belongsTo(Hogar, { as: 'hogarPredeterminado', foreignKey: 'hogarPredeterminadoId' });

Usuario.hasMany(Sesion, { as: 'sesiones', foreignKey: 'usuarioId' });
Sesion.belongsTo(Usuario, { as: 'usuario', foreignKey: 'usuarioId' });
Sesion.belongsTo(Sesion, { as: 'reemplazadaPor', foreignKey: 'reemplazadaPorId' });

Usuario.hasMany(TokenVerificacion, { as: 'tokensVerificacion', foreignKey: 'usuarioId' });
TokenVerificacion.belongsTo(Usuario, { as: 'usuario', foreignKey: 'usuarioId' });

Usuario.hasMany(DispositivoPush, { as: 'dispositivosPush', foreignKey: 'usuarioId' });
DispositivoPush.belongsTo(Usuario, { as: 'usuario', foreignKey: 'usuarioId' });

Rol.belongsToMany(Permiso, { as: 'permisos', through: RolPermiso, foreignKey: 'rolId', otherKey: 'permisoId' });
Permiso.belongsToMany(Rol, { as: 'roles', through: RolPermiso, foreignKey: 'permisoId', otherKey: 'rolId' });
RolPermiso.belongsTo(Rol, { as: 'rol', foreignKey: 'rolId' });
RolPermiso.belongsTo(Permiso, { as: 'permiso', foreignKey: 'permisoId' });

// ---- Tenant ----
Hogar.belongsTo(Usuario, { as: 'creadoPor', foreignKey: 'creadoPorId' });
Usuario.hasMany(Hogar, { as: 'hogaresCreados', foreignKey: 'creadoPorId' });

Hogar.hasMany(MiembroHogar, { as: 'miembros', foreignKey: 'hogarId' });
MiembroHogar.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });
Usuario.hasMany(MiembroHogar, { as: 'membresias', foreignKey: 'usuarioId' });
MiembroHogar.belongsTo(Usuario, { as: 'usuario', foreignKey: 'usuarioId' });
MiembroHogar.belongsTo(Perfil, { as: 'perfil', foreignKey: 'usuarioId', targetKey: 'usuarioId' });
MiembroHogar.belongsTo(Rol, { as: 'rol', foreignKey: 'rolId' });

Hogar.hasMany(InvitacionHogar, { as: 'invitaciones', foreignKey: 'hogarId' });
InvitacionHogar.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });
InvitacionHogar.belongsTo(Rol, { as: 'rol', foreignKey: 'rolId' });
InvitacionHogar.belongsTo(Usuario, { as: 'invitadoPor', foreignKey: 'invitadoPorId' });
InvitacionHogar.belongsTo(Perfil, { as: 'invitadoPorPerfil', foreignKey: 'invitadoPorId', targetKey: 'usuarioId' });
InvitacionHogar.belongsTo(Usuario, { as: 'aceptadaPor', foreignKey: 'aceptadaPorId' });

// ---- Catálogos ----
Hogar.hasMany(Categoria, { as: 'categorias', foreignKey: 'hogarId' });
Categoria.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });

Hogar.hasMany(ServicioRecurrente, { as: 'serviciosRecurrentes', foreignKey: 'hogarId' });
ServicioRecurrente.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });
Categoria.hasMany(ServicioRecurrente, { as: 'serviciosRecurrentes', foreignKey: 'categoriaId' });
ServicioRecurrente.belongsTo(Categoria, { as: 'categoria', foreignKey: 'categoriaId' });

// ---- Dinero ----
Hogar.hasMany(Gasto, { as: 'gastos', foreignKey: 'hogarId' });
Gasto.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });
Categoria.hasMany(Gasto, { as: 'gastos', foreignKey: 'categoriaId' });
Gasto.belongsTo(Categoria, { as: 'categoria', foreignKey: 'categoriaId' });
ServicioRecurrente.hasMany(Gasto, { as: 'gastos', foreignKey: 'servicioRecurrenteId' });
Gasto.belongsTo(ServicioRecurrente, { as: 'servicioRecurrente', foreignKey: 'servicioRecurrenteId' });
Gasto.belongsTo(Usuario, { as: 'pagadoPor', foreignKey: 'pagadoPorId' });
Gasto.belongsTo(Perfil, { as: 'pagadoPorPerfil', foreignKey: 'pagadoPorId', targetKey: 'usuarioId' });
Gasto.belongsTo(Usuario, { as: 'creadoPor', foreignKey: 'creadoPorId' });

Gasto.hasMany(GastoReparto, { as: 'reparto', foreignKey: 'gastoId' });
GastoReparto.belongsTo(Gasto, { as: 'gasto', foreignKey: 'gastoId' });
GastoReparto.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });
GastoReparto.belongsTo(Usuario, { as: 'usuario', foreignKey: 'usuarioId' });
GastoReparto.belongsTo(Perfil, { as: 'perfil', foreignKey: 'usuarioId', targetKey: 'usuarioId' });

Hogar.hasMany(Liquidacion, { as: 'liquidaciones', foreignKey: 'hogarId' });
Liquidacion.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });
Liquidacion.belongsTo(Usuario, { as: 'deUsuario', foreignKey: 'deUsuarioId' });
Liquidacion.belongsTo(Usuario, { as: 'paraUsuario', foreignKey: 'paraUsuarioId' });
Liquidacion.belongsTo(Usuario, { as: 'creadoPor', foreignKey: 'creadoPorId' });
Liquidacion.belongsTo(Perfil, { as: 'dePerfil', foreignKey: 'deUsuarioId', targetKey: 'usuarioId' });
Liquidacion.belongsTo(Perfil, { as: 'paraPerfil', foreignKey: 'paraUsuarioId', targetKey: 'usuarioId' });

// ---- Avisos y auditoría ----
Hogar.hasMany(NotificacionEnviada, { as: 'notificacionesEnviadas', foreignKey: 'hogarId' });
NotificacionEnviada.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });
NotificacionEnviada.belongsTo(Usuario, { as: 'usuario', foreignKey: 'usuarioId' });
NotificacionEnviada.belongsTo(ServicioRecurrente, { as: 'servicioRecurrente', foreignKey: 'servicioRecurrenteId' });

Hogar.hasMany(Auditoria, { as: 'auditoria', foreignKey: 'hogarId' });
Auditoria.belongsTo(Hogar, { as: 'hogar', foreignKey: 'hogarId' });
Auditoria.belongsTo(Usuario, { as: 'usuario', foreignKey: 'usuarioId' });

// ---- Vistas ----
VwSaldoMiembro.belongsTo(Perfil, { as: 'perfil', foreignKey: 'usuarioId', targetKey: 'usuarioId', constraints: false });

export {
  VwSaldoMiembro,
  VwPermisoMiembro,
  Usuario,
  Perfil,
  Rol,
  Permiso,
  RolPermiso,
  Sesion,
  TokenVerificacion,
  DispositivoPush,
  Hogar,
  MiembroHogar,
  InvitacionHogar,
  Categoria,
  ServicioRecurrente,
  Gasto,
  GastoReparto,
  Liquidacion,
  NotificacionEnviada,
  Auditoria,
};
