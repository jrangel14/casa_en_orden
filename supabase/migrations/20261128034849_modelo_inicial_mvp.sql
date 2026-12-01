-- =============================================================================
-- CASA EN ORDEN · Modelo de datos del MVP (PostgreSQL / Supabase)
-- Versión 1.0 · 2026-11-28
--
-- Multitenant: cada HOGAR es un tenant. Todas las tablas de negocio llevan
-- hogar_id y se relacionan con llaves compuestas (hogar_id, id), de modo que la
-- base de datos impide mezclar datos de hogares distintos.
--
-- Convenciones:
--   · Tablas y columnas en español, snake_case, sin tildes ni ñ.
--   · IDs UUID (gen_random_uuid); catálogos fijos con SMALLINT.
--   · Dinero en pesos enteros (columnas *_cop); porcentajes en puntos básicos
--     (5000 = 50,00 %).
--   · Borrado lógico en TODAS las tablas con la columna activo (SMALLINT):
--     0 = activo (valor por defecto), 1 = inactivo. Nunca se hace DELETE.
--
-- Ejecutar una sola vez en el SQL Editor de Supabase (o como migración).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Utilidades
-- -----------------------------------------------------------------------------

-- Actualiza fecha_actualizacion en cada UPDATE.
CREATE OR REPLACE FUNCTION fn_actualizar_fecha()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.fecha_actualizacion := now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. Tipos (enums)
-- -----------------------------------------------------------------------------

CREATE TYPE estado_usuario     AS ENUM ('PENDIENTE_VERIFICACION', 'ACTIVO', 'BLOQUEADO', 'ELIMINADO');
CREATE TYPE tipo_token         AS ENUM ('VERIFICAR_CORREO', 'RECUPERAR_CONTRASENA');
CREATE TYPE plataforma_movil   AS ENUM ('IOS', 'ANDROID');
CREATE TYPE estado_miembro     AS ENUM ('ACTIVO', 'RETIRADO');
CREATE TYPE modo_reparto       AS ENUM ('IGUAL', 'PERSONALIZADO');
CREATE TYPE tipo_categoria     AS ENUM ('SERVICIO', 'MERCADO', 'OTRO');
CREATE TYPE origen_gasto       AS ENUM ('MANUAL', 'IMPORTACION');
CREATE TYPE tipo_notificacion  AS ENUM ('VENCIMIENTO_SERVICIO', 'GASTO_REGISTRADO', 'LIQUIDACION_REGISTRADA', 'INVITACION');

-- -----------------------------------------------------------------------------
-- 2. Seguridad: usuarios, perfiles, roles y permisos
-- -----------------------------------------------------------------------------

-- Credenciales y estado de la cuenta (lo mínimo para autenticar).
CREATE TABLE usuarios (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  correo               varchar(255) NOT NULL UNIQUE,
  contrasena_hash      text         NOT NULL,                 -- argon2id
  estado               estado_usuario NOT NULL DEFAULT 'PENDIENTE_VERIFICACION',
  correo_verificado_en timestamptz,
  es_superadmin        boolean      NOT NULL DEFAULT false,   -- soporte de la plataforma (CAPTUS)
  intentos_fallidos    smallint     NOT NULL DEFAULT 0,
  bloqueado_hasta      timestamptz,
  ultimo_acceso        timestamptz,
  fecha_creacion       timestamptz  NOT NULL DEFAULT now(),
  fecha_actualizacion  timestamptz  NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT usuarios_correo_minusculas_chk CHECK (correo = lower(correo)),
  CONSTRAINT usuarios_activo_chk CHECK (activo IN (0, 1))
);

-- Datos personales y preferencias (1 a 1 con usuarios).
CREATE TABLE perfiles (
  usuario_id              uuid PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  nombres                 varchar(80)  NOT NULL,
  apellidos               varchar(80),
  telefono                varchar(20),
  foto_url                text,
  idioma                  varchar(5)   NOT NULL DEFAULT 'es',
  zona_horaria            varchar(50)  NOT NULL DEFAULT 'America/Bogota',
  moneda                  char(3)      NOT NULL DEFAULT 'COP',
  notificaciones_push     boolean      NOT NULL DEFAULT true,
  notificaciones_correo   boolean      NOT NULL DEFAULT true,
  hogar_predeterminado_id uuid,                                -- FK se agrega después de crear hogares
  fecha_creacion          timestamptz  NOT NULL DEFAULT now(),
  fecha_actualizacion     timestamptz  NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT perfiles_activo_chk CHECK (activo IN (0, 1))
);

-- Roles dentro de un hogar (catálogo fijo).
CREATE TABLE roles (
  id          smallint PRIMARY KEY,
  codigo      varchar(30)  NOT NULL UNIQUE,
  nombre      varchar(60)  NOT NULL,
  descripcion varchar(255),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT roles_activo_chk CHECK (activo IN (0, 1))
);

-- Acciones que se pueden permitir (catálogo fijo).
CREATE TABLE permisos (
  id          smallint PRIMARY KEY,
  codigo      varchar(60)  NOT NULL UNIQUE,   -- modulo.accion
  modulo      varchar(30)  NOT NULL,
  descripcion varchar(255) NOT NULL,
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT permisos_activo_chk CHECK (activo IN (0, 1))
);

-- Qué permisos tiene cada rol.
CREATE TABLE roles_permisos (
  rol_id     smallint NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permiso_id smallint NOT NULL REFERENCES permisos(id) ON DELETE CASCADE,
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  PRIMARY KEY (rol_id, permiso_id),
  CONSTRAINT roles_permisos_activo_chk CHECK (activo IN (0, 1))
);

-- Sesiones activas (refresh tokens con rotación). Solo se guarda el hash.
CREATE TABLE sesiones (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id         uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash         text NOT NULL UNIQUE,
  dispositivo        varchar(255),
  ip                 inet,
  expira_en          timestamptz NOT NULL,
  revocada_en        timestamptz,
  reemplazada_por_id uuid REFERENCES sesiones(id) ON DELETE SET NULL,
  fecha_creacion     timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT sesiones_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX sesiones_usuario_idx ON sesiones (usuario_id);

-- Tokens de un solo uso: verificar correo y recuperar contraseña.
CREATE TABLE tokens_verificacion (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id     uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo           tipo_token NOT NULL,
  token_hash     text NOT NULL UNIQUE,
  expira_en      timestamptz NOT NULL,
  usado_en       timestamptz,
  fecha_creacion timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT tokens_verificacion_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX tokens_verificacion_usuario_idx ON tokens_verificacion (usuario_id, tipo);

-- Celulares registrados para notificaciones push (Expo).
CREATE TABLE dispositivos_push (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id      uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_expo      text NOT NULL UNIQUE,
  plataforma      plataforma_movil NOT NULL,
  ultimo_uso      timestamptz NOT NULL DEFAULT now(),
  fecha_creacion  timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT dispositivos_push_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX dispositivos_push_usuario_idx ON dispositivos_push (usuario_id);

-- -----------------------------------------------------------------------------
-- 3. Tenant: hogares, miembros e invitaciones
-- -----------------------------------------------------------------------------

CREATE TABLE hogares (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre              varchar(80) NOT NULL,
  moneda              char(3)     NOT NULL DEFAULT 'COP',
  modo_reparto        modo_reparto NOT NULL DEFAULT 'IGUAL',
  creado_por_id       uuid        NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  fecha_creacion      timestamptz NOT NULL DEFAULT now(),
  fecha_actualizacion timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT hogares_moneda_chk CHECK (moneda = 'COP'),
  CONSTRAINT hogares_activo_chk CHECK (activo IN (0, 1))
);

ALTER TABLE perfiles
  ADD CONSTRAINT perfiles_hogar_predeterminado_fk
  FOREIGN KEY (hogar_predeterminado_id) REFERENCES hogares(id) ON DELETE SET NULL;

CREATE TABLE miembros_hogar (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hogar_id        uuid     NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  usuario_id      uuid     NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  rol_id          smallint NOT NULL REFERENCES roles(id),
  estado          estado_miembro NOT NULL DEFAULT 'ACTIVO',
  porcentaje_bps  integer  NOT NULL DEFAULT 5000,   -- se usa si modo_reparto = PERSONALIZADO
  fecha_ingreso   timestamptz NOT NULL DEFAULT now(),
  fecha_retiro    timestamptz,
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT miembros_hogar_unico UNIQUE (hogar_id, usuario_id),
  CONSTRAINT miembros_hogar_porcentaje_chk CHECK (porcentaje_bps BETWEEN 0 AND 10000),
  CONSTRAINT miembros_hogar_retiro_chk CHECK ((estado = 'RETIRADO') = (fecha_retiro IS NOT NULL)),
  CONSTRAINT miembros_hogar_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX miembros_hogar_usuario_idx ON miembros_hogar (usuario_id);
-- Un solo propietario activo por hogar (rol 1 = PROPIETARIO).
CREATE UNIQUE INDEX miembros_hogar_un_propietario_idx
  ON miembros_hogar (hogar_id) WHERE rol_id = 1 AND estado = 'ACTIVO' AND activo = 0;

CREATE TABLE invitaciones_hogar (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hogar_id        uuid        NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  codigo          varchar(12) NOT NULL UNIQUE,
  correo          varchar(255),                      -- opcional: invitación dirigida
  rol_id          smallint    NOT NULL DEFAULT 3 REFERENCES roles(id),
  invitado_por_id uuid        NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  aceptada_por_id uuid        REFERENCES usuarios(id) ON DELETE SET NULL,
  expira_en       timestamptz NOT NULL,
  aceptada_en     timestamptz,
  revocada_en     timestamptz,
  fecha_creacion  timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT invitaciones_hogar_expiracion_chk CHECK (expira_en > fecha_creacion),
  CONSTRAINT invitaciones_hogar_no_propietario_chk CHECK (rol_id <> 1),
  CONSTRAINT invitaciones_hogar_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX invitaciones_hogar_hogar_idx ON invitaciones_hogar (hogar_id);

-- -----------------------------------------------------------------------------
-- 4. Catálogos del hogar
-- -----------------------------------------------------------------------------

CREATE TABLE categorias (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hogar_id       uuid        NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  nombre         varchar(60) NOT NULL,
  tipo           tipo_categoria NOT NULL,
  icono          varchar(40),
  fecha_creacion timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT categorias_nombre_unico UNIQUE (hogar_id, nombre),
  CONSTRAINT categorias_tenant_unico UNIQUE (hogar_id, id),
  CONSTRAINT categorias_activo_chk CHECK (activo IN (0, 1))
);

CREATE TABLE servicios_recurrentes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hogar_id            uuid        NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  categoria_id        uuid        NOT NULL,
  nombre              varchar(80) NOT NULL,            -- Luz, Agua, Administración
  proveedor           varchar(80),                     -- Air-e, Triple A
  dia_vencimiento     smallint    NOT NULL,
  dias_recordatorio   smallint    NOT NULL DEFAULT 3,
  fecha_creacion      timestamptz NOT NULL DEFAULT now(),
  fecha_actualizacion timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT servicios_recurrentes_tenant_unico UNIQUE (hogar_id, id),
  CONSTRAINT servicios_recurrentes_categoria_fk
    FOREIGN KEY (hogar_id, categoria_id) REFERENCES categorias(hogar_id, id) ON DELETE RESTRICT,
  CONSTRAINT servicios_recurrentes_dia_chk CHECK (dia_vencimiento BETWEEN 1 AND 31),
  CONSTRAINT servicios_recurrentes_recordatorio_chk CHECK (dias_recordatorio BETWEEN 0 AND 15),
  CONSTRAINT servicios_recurrentes_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX servicios_recurrentes_activos_idx ON servicios_recurrentes (hogar_id) WHERE activo = 0;

-- -----------------------------------------------------------------------------
-- 5. Movimientos financieros
-- -----------------------------------------------------------------------------

CREATE TABLE gastos (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hogar_id                uuid    NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  categoria_id            uuid    NOT NULL,
  servicio_recurrente_id  uuid,
  pagado_por_id           uuid    NOT NULL,                 -- usuario miembro del hogar
  creado_por_id           uuid    NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  valor_cop               integer NOT NULL,
  fecha_gasto             date    NOT NULL,
  periodo                 date    NOT NULL,                 -- primer día del mes: 2026-11-01
  comercio                varchar(80),                      -- Olímpica, Ara, D1
  nota                    varchar(500),
  factura_url             text,                             -- foto en Supabase Storage
  origen                  origen_gasto NOT NULL DEFAULT 'MANUAL',
  fecha_creacion          timestamptz NOT NULL DEFAULT now(),
  fecha_actualizacion     timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT gastos_tenant_unico UNIQUE (hogar_id, id),
  CONSTRAINT gastos_categoria_fk
    FOREIGN KEY (hogar_id, categoria_id) REFERENCES categorias(hogar_id, id) ON DELETE RESTRICT,
  CONSTRAINT gastos_servicio_fk
    FOREIGN KEY (hogar_id, servicio_recurrente_id) REFERENCES servicios_recurrentes(hogar_id, id) ON DELETE RESTRICT,
  CONSTRAINT gastos_pagado_por_fk
    FOREIGN KEY (hogar_id, pagado_por_id) REFERENCES miembros_hogar(hogar_id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT gastos_valor_chk CHECK (valor_cop > 0),
  CONSTRAINT gastos_periodo_chk CHECK (periodo = date_trunc('month', periodo)::date),
  CONSTRAINT gastos_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX gastos_periodo_idx   ON gastos (hogar_id, periodo) WHERE activo = 0;
CREATE INDEX gastos_fecha_idx     ON gastos (hogar_id, fecha_gasto);
CREATE INDEX gastos_categoria_idx ON gastos (hogar_id, categoria_id);

-- Parte de cada miembro en un gasto (se guarda al crear el gasto: un cambio
-- futuro de porcentajes no altera el historial). La suma debe igualar valor_cop.
CREATE TABLE gastos_reparto (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hogar_id   uuid    NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  gasto_id   uuid    NOT NULL,
  usuario_id uuid    NOT NULL,
  valor_cop  integer NOT NULL,
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT gastos_reparto_unico UNIQUE (gasto_id, usuario_id),
  CONSTRAINT gastos_reparto_gasto_fk
    FOREIGN KEY (hogar_id, gasto_id) REFERENCES gastos(hogar_id, id) ON DELETE CASCADE,
  CONSTRAINT gastos_reparto_miembro_fk
    FOREIGN KEY (hogar_id, usuario_id) REFERENCES miembros_hogar(hogar_id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT gastos_reparto_valor_chk CHECK (valor_cop >= 0),
  CONSTRAINT gastos_reparto_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX gastos_reparto_usuario_idx ON gastos_reparto (hogar_id, usuario_id);

-- Pagos entre miembros para saldar cuentas.
CREATE TABLE liquidaciones (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hogar_id          uuid    NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  de_usuario_id     uuid    NOT NULL,
  para_usuario_id   uuid    NOT NULL,
  valor_cop         integer NOT NULL,
  fecha_liquidacion date    NOT NULL,
  nota              varchar(255),
  creado_por_id     uuid    NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  fecha_creacion    timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT liquidaciones_de_fk
    FOREIGN KEY (hogar_id, de_usuario_id) REFERENCES miembros_hogar(hogar_id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT liquidaciones_para_fk
    FOREIGN KEY (hogar_id, para_usuario_id) REFERENCES miembros_hogar(hogar_id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT liquidaciones_valor_chk CHECK (valor_cop > 0),
  CONSTRAINT liquidaciones_miembros_distintos_chk CHECK (de_usuario_id <> para_usuario_id),
  CONSTRAINT liquidaciones_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX liquidaciones_hogar_idx ON liquidaciones (hogar_id, fecha_liquidacion) WHERE activo = 0;

-- -----------------------------------------------------------------------------
-- 6. Notificaciones y auditoría
-- -----------------------------------------------------------------------------

-- Avisos enviados: evita repetir el mismo recordatorio.
CREATE TABLE notificaciones_enviadas (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hogar_id               uuid NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  usuario_id             uuid NOT NULL,
  servicio_recurrente_id uuid,
  tipo                   tipo_notificacion NOT NULL,
  periodo                date,
  fecha_envio            timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT notificaciones_miembro_fk
    FOREIGN KEY (hogar_id, usuario_id) REFERENCES miembros_hogar(hogar_id, usuario_id) ON DELETE CASCADE,
  CONSTRAINT notificaciones_servicio_fk
    FOREIGN KEY (hogar_id, servicio_recurrente_id) REFERENCES servicios_recurrentes(hogar_id, id) ON DELETE CASCADE,
  CONSTRAINT notificaciones_enviadas_activo_chk CHECK (activo IN (0, 1))
);
CREATE UNIQUE INDEX notificaciones_vencimiento_unico
  ON notificaciones_enviadas (servicio_recurrente_id, usuario_id, periodo)
  WHERE tipo = 'VENCIMIENTO_SERVICIO';

-- Registro de acciones importantes (quién hizo qué y cuándo).
CREATE TABLE auditoria (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hogar_id    uuid REFERENCES hogares(id) ON DELETE CASCADE,  -- NULL = acción de cuenta
  usuario_id  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  accion      varchar(40) NOT NULL,     -- CREAR, EDITAR, ELIMINAR, INICIAR_SESION...
  entidad     varchar(40) NOT NULL,     -- gastos, liquidaciones, miembros_hogar...
  entidad_id  uuid,
  datos       jsonb,                    -- valores antes/después
  ip          inet,
  fecha       timestamptz NOT NULL DEFAULT now(),
  activo smallint NOT NULL DEFAULT 0,  -- borrado lógico: 0 = activo, 1 = inactivo
  CONSTRAINT auditoria_activo_chk CHECK (activo IN (0, 1))
);
CREATE INDEX auditoria_hogar_idx ON auditoria (hogar_id, fecha DESC);

-- -----------------------------------------------------------------------------
-- 7. Triggers de fecha_actualizacion
-- -----------------------------------------------------------------------------

CREATE TRIGGER trg_usuarios_fecha              BEFORE UPDATE ON usuarios              FOR EACH ROW EXECUTE FUNCTION fn_actualizar_fecha();
CREATE TRIGGER trg_perfiles_fecha              BEFORE UPDATE ON perfiles              FOR EACH ROW EXECUTE FUNCTION fn_actualizar_fecha();
CREATE TRIGGER trg_hogares_fecha               BEFORE UPDATE ON hogares               FOR EACH ROW EXECUTE FUNCTION fn_actualizar_fecha();
CREATE TRIGGER trg_servicios_recurrentes_fecha BEFORE UPDATE ON servicios_recurrentes FOR EACH ROW EXECUTE FUNCTION fn_actualizar_fecha();
CREATE TRIGGER trg_gastos_fecha                BEFORE UPDATE ON gastos                FOR EACH ROW EXECUTE FUNCTION fn_actualizar_fecha();

-- -----------------------------------------------------------------------------
-- 8. Datos base: roles y permisos
-- -----------------------------------------------------------------------------

INSERT INTO roles (id, codigo, nombre, descripcion) VALUES
  (1, 'PROPIETARIO',   'Propietario',   'Creó el hogar. Control total, incluido eliminar el hogar.'),
  (2, 'ADMINISTRADOR', 'Administrador', 'Gestiona miembros, catálogos y todos los gastos.'),
  (3, 'MIEMBRO',       'Miembro',       'Registra y edita sus propios gastos y liquidaciones.'),
  (4, 'LECTOR',        'Lector',        'Solo consulta gastos, saldos y reportes.');

INSERT INTO permisos (id, codigo, modulo, descripcion) VALUES
  (1,  'hogar.ver',                'hogar',         'Ver los datos del hogar'),
  (2,  'hogar.editar',             'hogar',         'Editar nombre y modo de reparto'),
  (3,  'hogar.eliminar',           'hogar',         'Eliminar el hogar'),
  (4,  'miembros.ver',             'miembros',      'Ver los miembros'),
  (5,  'miembros.invitar',         'miembros',      'Crear invitaciones'),
  (6,  'miembros.gestionar',       'miembros',      'Cambiar roles, porcentajes y retirar miembros'),
  (7,  'categorias.gestionar',     'categorias',    'Crear, editar y archivar categorías'),
  (8,  'servicios.gestionar',      'servicios',     'Configurar servicios recurrentes y vencimientos'),
  (9,  'gastos.ver',               'gastos',        'Ver los gastos del hogar'),
  (10, 'gastos.crear',             'gastos',        'Registrar gastos'),
  (11, 'gastos.editar_propios',    'gastos',        'Editar o eliminar gastos que creó el usuario'),
  (12, 'gastos.editar_todos',      'gastos',        'Editar o eliminar cualquier gasto'),
  (13, 'liquidaciones.ver',        'liquidaciones', 'Ver saldos y liquidaciones'),
  (14, 'liquidaciones.crear',      'liquidaciones', 'Registrar liquidaciones'),
  (15, 'liquidaciones.eliminar',   'liquidaciones', 'Anular liquidaciones'),
  (16, 'reportes.ver',             'reportes',      'Ver el panel, tendencias y recomendaciones'),
  (17, 'auditoria.ver',            'auditoria',     'Ver el historial de acciones del hogar');

-- PROPIETARIO: todo.
INSERT INTO roles_permisos (rol_id, permiso_id) SELECT 1, id FROM permisos;
-- ADMINISTRADOR: todo menos eliminar el hogar.
INSERT INTO roles_permisos (rol_id, permiso_id) SELECT 2, id FROM permisos WHERE codigo <> 'hogar.eliminar';
-- MIEMBRO: operación diaria.
INSERT INTO roles_permisos (rol_id, permiso_id)
  SELECT 3, id FROM permisos WHERE codigo IN (
    'hogar.ver', 'miembros.ver', 'miembros.invitar', 'gastos.ver', 'gastos.crear',
    'gastos.editar_propios', 'liquidaciones.ver', 'liquidaciones.crear', 'reportes.ver');
-- LECTOR: solo lectura.
INSERT INTO roles_permisos (rol_id, permiso_id)
  SELECT 4, id FROM permisos WHERE codigo IN (
    'hogar.ver', 'miembros.ver', 'gastos.ver', 'liquidaciones.ver', 'reportes.ver');

-- -----------------------------------------------------------------------------
-- 9. Funciones y vistas de negocio
-- -----------------------------------------------------------------------------

-- ¿El usuario tiene este permiso en este hogar? (lo usa el middleware de Express)
CREATE OR REPLACE FUNCTION fn_tiene_permiso(p_usuario_id uuid, p_hogar_id uuid, p_permiso varchar)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM miembros_hogar m
    JOIN roles_permisos rp ON rp.rol_id = m.rol_id
    JOIN permisos p        ON p.id = rp.permiso_id
    WHERE m.usuario_id = p_usuario_id
      AND m.hogar_id   = p_hogar_id
      AND m.estado     = 'ACTIVO'
      AND m.activo     = 0
      AND rp.activo    = 0
      AND p.activo     = 0
      AND p.codigo     = p_permiso
  );
$$;

-- Permisos de un usuario en un hogar (para enviarlos a la app al iniciar sesión).
CREATE VIEW vw_permisos_miembro
WITH (security_invoker = true) AS
SELECT m.hogar_id, m.usuario_id, r.codigo AS rol, p.codigo AS permiso
FROM miembros_hogar m
JOIN roles r           ON r.id = m.rol_id
JOIN roles_permisos rp ON rp.rol_id = m.rol_id
JOIN permisos p        ON p.id = rp.permiso_id
WHERE m.estado = 'ACTIVO' AND m.activo = 0 AND rp.activo = 0 AND p.activo = 0;

-- Saldo de cada miembro:
--   saldo > 0 → le deben dinero · saldo < 0 → debe dinero.
--   saldo = pagado − su parte + entregado en liquidaciones − recibido.
CREATE VIEW vw_saldos_miembros
WITH (security_invoker = true) AS
WITH pagado AS (
  SELECT hogar_id, pagado_por_id AS usuario_id, SUM(valor_cop)::bigint AS total
  FROM gastos WHERE activo = 0
  GROUP BY hogar_id, pagado_por_id
),
le_corresponde AS (
  SELECT r.hogar_id, r.usuario_id, SUM(r.valor_cop)::bigint AS total
  FROM gastos_reparto r
  JOIN gastos g ON g.hogar_id = r.hogar_id AND g.id = r.gasto_id
  WHERE g.activo = 0 AND r.activo = 0
  GROUP BY r.hogar_id, r.usuario_id
),
entregado AS (
  SELECT hogar_id, de_usuario_id AS usuario_id, SUM(valor_cop)::bigint AS total
  FROM liquidaciones WHERE activo = 0
  GROUP BY hogar_id, de_usuario_id
),
recibido AS (
  SELECT hogar_id, para_usuario_id AS usuario_id, SUM(valor_cop)::bigint AS total
  FROM liquidaciones WHERE activo = 0
  GROUP BY hogar_id, para_usuario_id
)
SELECT
  m.hogar_id,
  m.usuario_id,
  COALESCE(pa.total, 0) AS pagado_cop,
  COALESCE(lc.total, 0) AS le_corresponde_cop,
  COALESCE(en.total, 0) AS entregado_cop,
  COALESCE(re.total, 0) AS recibido_cop,
  COALESCE(pa.total, 0) - COALESCE(lc.total, 0) + COALESCE(en.total, 0) - COALESCE(re.total, 0) AS saldo_cop
FROM miembros_hogar m
LEFT JOIN pagado         pa ON pa.hogar_id = m.hogar_id AND pa.usuario_id = m.usuario_id
LEFT JOIN le_corresponde lc ON lc.hogar_id = m.hogar_id AND lc.usuario_id = m.usuario_id
LEFT JOIN entregado      en ON en.hogar_id = m.hogar_id AND en.usuario_id = m.usuario_id
LEFT JOIN recibido       re ON re.hogar_id = m.hogar_id AND re.usuario_id = m.usuario_id
WHERE m.activo = 0;

-- -----------------------------------------------------------------------------
-- 10. Seguridad: Row Level Security
-- La app no usa la API REST pública de Supabase: todo pasa por Express, que se
-- conecta con el usuario dueño de las tablas (no le aplica RLS). Activar RLS sin
-- políticas bloquea el acceso con las llaves anon / authenticated.
-- -----------------------------------------------------------------------------

ALTER TABLE usuarios                ENABLE ROW LEVEL SECURITY;
ALTER TABLE perfiles                ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE permisos                ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles_permisos          ENABLE ROW LEVEL SECURITY;
ALTER TABLE sesiones                ENABLE ROW LEVEL SECURITY;
ALTER TABLE tokens_verificacion     ENABLE ROW LEVEL SECURITY;
ALTER TABLE dispositivos_push       ENABLE ROW LEVEL SECURITY;
ALTER TABLE hogares                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE miembros_hogar          ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitaciones_hogar      ENABLE ROW LEVEL SECURITY;
ALTER TABLE categorias              ENABLE ROW LEVEL SECURITY;
ALTER TABLE servicios_recurrentes   ENABLE ROW LEVEL SECURITY;
ALTER TABLE gastos                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE gastos_reparto          ENABLE ROW LEVEL SECURITY;
ALTER TABLE liquidaciones           ENABLE ROW LEVEL SECURITY;
ALTER TABLE notificaciones_enviadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditoria               ENABLE ROW LEVEL SECURITY;

-- La función de permisos no debe ser invocable desde la API pública.
REVOKE EXECUTE ON FUNCTION fn_tiene_permiso(uuid, uuid, varchar) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION fn_tiene_permiso(uuid, uuid, varchar) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION fn_tiene_permiso(uuid, uuid, varchar) FROM authenticated';
  END IF;
END $$;

COMMIT;
