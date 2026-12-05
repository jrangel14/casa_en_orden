# Modelo de datos (Supabase · proyecto CasaEnOrden)

Migraciones aplicadas: `20261128034849_modelo_inicial_mvp` (2026-11-28) y `20261130234832_estado_numerico`
(2026-11-30). **Pendientes de aplicar en Supabase:** `20261204180000_eliminar_cuenta_politica_datos` (D-50, D-51) y
`20261204200000_intentos_codigos` (D-52).
18 tablas, todas con `estado` SMALLINT (1 = activo, -1 = inactivo; CHECK `<tabla>_estado_chk`)
y RLS activo sin políticas. Ya no existen la columna `activo` ni los enums `estado_usuario` / `estado_miembro`.

Reglas de estado:
- Usuario eliminado = `estado = -1`, anonimizado: correo `eliminado+<id>@casaenorden.invalid`, `contrasena_hash`
  NULL (CHECK `usuarios_contrasena_eliminado_chk`: solo con estado -1) y perfil "Usuario eliminado" sin datos
  personales (D-50). Bloqueado = `bloqueado_hasta > now()` (`'infinity'` = indefinido).
  Pendiente de verificar = `correo_verificado_en IS NULL`.
- Miembro retirado = `estado = -1` + `fecha_retiro` (la coherencia la garantiza la API; ya no hay CHECK).

## Tablas

| Grupo | Tabla | Clave / tenant | Para qué |
|---|---|---|---|
| Seguridad | `usuarios` | id | Correo (minúsculas, único global), contrasena_hash (NULL solo si estado -1), correo_verificado_en, intentos_fallidos, bloqueado_hasta, es_superadmin, politica_datos_version + politica_datos_aceptada_en (Ley 1581; ambas o ninguna, CHECK `usuarios_politica_datos_chk`) |
| | `perfiles` | usuario_id (1:1) | Nombres, apellidos, teléfono, foto, idioma, zona horaria, preferencias, hogar_predeterminado_id |
| | `roles` | id SMALLINT | 1 PROPIETARIO, 2 ADMINISTRADOR, 3 MIEMBRO, 4 LECTOR |
| | `permisos` | id SMALLINT | 17 códigos `modulo.accion` |
| | `roles_permisos` | (rol_id, permiso_id) | Permisos por rol |
| | `sesiones` | id | Refresh tokens (hash), rotación con reemplazada_por_id |
| | `tokens_verificacion` | id | Códigos de 6 dígitos VERIFICAR_CORREO (24 h) / RECUPERAR_CONTRASENA (15 min): `token_hash` = HMAC("<id>:<código>"), `expira_en`, `usado_en` (un solo uso), `intentos` (máx. 5). Un código nuevo deja el anterior del mismo tipo en estado -1 (D-52) |
| | `dispositivos_push` | id | Token Expo por usuario y plataforma |
| Tenant | `hogares` | id | Nombre, moneda (COP), modo_reparto (IGUAL / PERSONALIZADO) |
| | `miembros_hogar` | (hogar_id, usuario_id) único | rol_id, porcentaje_bps, fecha_ingreso, fecha_retiro; un solo PROPIETARIO con estado 1 (índice parcial) |
| | `invitaciones_hogar` | hogar_id | Código único, correo opcional, rol, expira_en, aceptada_en |
| Catálogos | `categorias` | (hogar_id, id) | Nombre único por hogar, tipo (SERVICIO / MERCADO / OTRO), icono |
| | `servicios_recurrentes` | (hogar_id, id) | Luz, agua…: proveedor, dia_vencimiento (1–31), dias_recordatorio |
| Dinero | `gastos` | (hogar_id, id) | categoria, servicio_recurrente?, pagado_por_id (miembro), valor_cop > 0, fecha_gasto, periodo (1.er día del mes), comercio, factura_url, origen |
| | `gastos_reparto` | (gasto_id, usuario_id) único | Parte de cada miembro; suma = valor del gasto |
| | `liquidaciones` | hogar_id | de_usuario_id → para_usuario_id, valor_cop, fecha_liquidacion |
| Avisos | `notificaciones_enviadas` | hogar_id | Evita repetir recordatorios (único por servicio, usuario y periodo) |
| | `auditoria` | hogar_id (nullable) | accion, entidad, entidad_id, datos jsonb, ip |

## Vistas y funciones

- `vw_saldos_miembros` (hogar_id, usuario_id, pagado_cop, le_corresponde_cop, entregado_cop, recibido_cop, saldo_cop).
  saldo > 0 → le deben; saldo < 0 → debe. Solo cuenta registros con estado = 1.
- `vw_permisos_miembro` (hogar_id, usuario_id, rol, permiso). Miembro, rol, rol_permiso y permiso con estado = 1.
- `fn_tiene_permiso(usuario_id, hogar_id, 'modulo.accion') → boolean`. Mismas condiciones que la vista.
- En la API las vistas se leen con modelos Sequelize de solo lectura: `VwSaldoMiembro` y `VwPermisoMiembro`
  (`src/models/vw-*.model.ts`). La API no llama a `fn_tiene_permiso`: consulta `VwPermisoMiembro`, que
  aplica las mismas condiciones (D-44).
- Las vistas usan `security_invoker = true`.
- `fn_actualizar_fecha()` trigger de `fecha_actualizacion` (usuarios, perfiles, hogares, servicios_recurrentes, gastos).

## Permisos por rol

| Permiso | Propietario | Administrador | Miembro | Lector |
|---|:-:|:-:|:-:|:-:|
| hogar.ver | ✓ | ✓ | ✓ | ✓ |
| hogar.editar | ✓ | ✓ | | |
| hogar.eliminar | ✓ | | | |
| miembros.ver | ✓ | ✓ | ✓ | ✓ |
| miembros.invitar | ✓ | ✓ | ✓ | |
| miembros.gestionar | ✓ | ✓ | | |
| categorias.gestionar | ✓ | ✓ | | |
| servicios.gestionar | ✓ | ✓ | | |
| gastos.ver | ✓ | ✓ | ✓ | ✓ |
| gastos.crear | ✓ | ✓ | ✓ | |
| gastos.editar_propios | ✓ | ✓ | ✓ | |
| gastos.editar_todos | ✓ | ✓ | | |
| liquidaciones.ver | ✓ | ✓ | ✓ | ✓ |
| liquidaciones.crear | ✓ | ✓ | ✓ | |
| liquidaciones.eliminar | ✓ | ✓ | | |
| reportes.ver | ✓ | ✓ | ✓ | ✓ |
| auditoria.ver | ✓ | ✓ | | |

## Categorías por defecto al crear un hogar (lógica del service)

Luz, Agua, Gas, Administración, Internet (SERVICIO) · Mercado (MERCADO) · Otros (OTRO).
