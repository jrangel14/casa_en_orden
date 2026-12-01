-- =============================================================================
-- CASA EN ORDEN · Migración: borrado lógico con columna "estado" numérica
-- Reemplaza la columna "activo" (0/1) en TODAS las tablas por:
--     estado SMALLINT NOT NULL DEFAULT 1   →  1 = activo, -1 = inactivo
-- y elimina los enums estado_usuario y estado_miembro:
--   · usuarios:       ELIMINADO → -1 · BLOQUEADO → bloqueado_hasta = 'infinity'
--                     PENDIENTE_VERIFICACION se deduce de correo_verificado_en IS NULL
--   · miembros_hogar: RETIRADO → -1 (fecha_retiro sigue registrando cuándo)
-- =============================================================================

-- 1. Vistas que dependen de las columnas a cambiar
DROP VIEW IF EXISTS vw_saldos_miembros;
DROP VIEW IF EXISTS vw_permisos_miembro;

-- 2. Los estados de texto existentes se guardan temporalmente
ALTER TABLE usuarios       RENAME COLUMN estado TO estado_anterior;
ALTER TABLE miembros_hogar RENAME COLUMN estado TO estado_anterior;

-- 3. Columna estado en todas las tablas, migrando el valor de activo
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'usuarios', 'perfiles', 'roles', 'permisos', 'roles_permisos', 'sesiones',
    'tokens_verificacion', 'dispositivos_push', 'hogares', 'miembros_hogar',
    'invitaciones_hogar', 'categorias', 'servicios_recurrentes', 'gastos',
    'gastos_reparto', 'liquidaciones', 'notificaciones_enviadas', 'auditoria'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN estado smallint NOT NULL DEFAULT 1', t);
    EXECUTE format('UPDATE %I SET estado = CASE WHEN activo = 0 THEN 1 ELSE -1 END', t);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (estado IN (1, -1))', t, t || '_estado_chk');
    EXECUTE format('ALTER TABLE %I DROP COLUMN activo', t);  -- elimina también sus CHECK e índices parciales
  END LOOP;
END $$;

-- 4. Estados de texto → numérico
UPDATE usuarios SET estado = -1 WHERE estado_anterior = 'ELIMINADO';
UPDATE usuarios SET bloqueado_hasta = 'infinity' WHERE estado_anterior = 'BLOQUEADO';
ALTER TABLE usuarios DROP COLUMN estado_anterior;

UPDATE miembros_hogar SET estado = -1 WHERE estado_anterior = 'RETIRADO';
ALTER TABLE miembros_hogar DROP COLUMN estado_anterior;  -- elimina también miembros_hogar_retiro_chk

DROP TYPE estado_usuario;
DROP TYPE estado_miembro;

-- 5. Índices parciales sobre registros activos
DROP INDEX IF EXISTS miembros_hogar_un_propietario_idx;
DROP INDEX IF EXISTS servicios_recurrentes_activos_idx;
DROP INDEX IF EXISTS gastos_periodo_idx;
DROP INDEX IF EXISTS liquidaciones_hogar_idx;

CREATE UNIQUE INDEX miembros_hogar_un_propietario_idx
  ON miembros_hogar (hogar_id) WHERE rol_id = 1 AND estado = 1;
CREATE INDEX servicios_recurrentes_activos_idx
  ON servicios_recurrentes (hogar_id) WHERE estado = 1;
CREATE INDEX gastos_periodo_idx
  ON gastos (hogar_id, periodo) WHERE estado = 1;
CREATE INDEX liquidaciones_hogar_idx
  ON liquidaciones (hogar_id, fecha_liquidacion) WHERE estado = 1;

-- 6. Función de permisos
CREATE OR REPLACE FUNCTION fn_tiene_permiso(p_usuario_id uuid, p_hogar_id uuid, p_permiso varchar)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM miembros_hogar m
    JOIN roles r           ON r.id = m.rol_id
    JOIN roles_permisos rp ON rp.rol_id = m.rol_id
    JOIN permisos p        ON p.id = rp.permiso_id
    WHERE m.usuario_id = p_usuario_id
      AND m.hogar_id   = p_hogar_id
      AND m.estado     = 1
      AND r.estado     = 1
      AND rp.estado    = 1
      AND p.estado     = 1
      AND p.codigo     = p_permiso
  );
$$;

-- 7. Vistas
CREATE VIEW vw_permisos_miembro
WITH (security_invoker = true) AS
SELECT m.hogar_id, m.usuario_id, r.codigo AS rol, p.codigo AS permiso
FROM miembros_hogar m
JOIN roles r           ON r.id = m.rol_id
JOIN roles_permisos rp ON rp.rol_id = m.rol_id
JOIN permisos p        ON p.id = rp.permiso_id
WHERE m.estado = 1 AND r.estado = 1 AND rp.estado = 1 AND p.estado = 1;

CREATE VIEW vw_saldos_miembros
WITH (security_invoker = true) AS
WITH pagado AS (
  SELECT hogar_id, pagado_por_id AS usuario_id, SUM(valor_cop)::bigint AS total
  FROM gastos WHERE estado = 1
  GROUP BY hogar_id, pagado_por_id
),
le_corresponde AS (
  SELECT r.hogar_id, r.usuario_id, SUM(r.valor_cop)::bigint AS total
  FROM gastos_reparto r
  JOIN gastos g ON g.hogar_id = r.hogar_id AND g.id = r.gasto_id
  WHERE g.estado = 1 AND r.estado = 1
  GROUP BY r.hogar_id, r.usuario_id
),
entregado AS (
  SELECT hogar_id, de_usuario_id AS usuario_id, SUM(valor_cop)::bigint AS total
  FROM liquidaciones WHERE estado = 1
  GROUP BY hogar_id, de_usuario_id
),
recibido AS (
  SELECT hogar_id, para_usuario_id AS usuario_id, SUM(valor_cop)::bigint AS total
  FROM liquidaciones WHERE estado = 1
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
WHERE m.estado = 1;
