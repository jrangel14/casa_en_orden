-- =============================================================================
-- CASA EN ORDEN · Migración: eliminar cuenta y aceptación de la política de datos (punto 2.5)
--
-- 1. contrasena_hash admite NULL, pero SOLO en cuentas eliminadas (estado = -1): al eliminar la cuenta
--    se borra el hash (D-50). El CHECK deja la regla en la base misma.
-- 2. Política de tratamiento de datos (Ley 1581 de 2012): versión aceptada y fecha (D-51).
--    Los usuarios existentes quedan con ambas columnas en NULL (no la han aceptado aún).
-- No toca datos existentes: todas las cuentas actuales tienen hash.
-- =============================================================================

ALTER TABLE usuarios ALTER COLUMN contrasena_hash DROP NOT NULL;

ALTER TABLE usuarios
  ADD CONSTRAINT usuarios_contrasena_eliminado_chk
  CHECK (contrasena_hash IS NOT NULL OR estado = -1);

ALTER TABLE usuarios
  ADD COLUMN politica_datos_version     varchar(20),
  ADD COLUMN politica_datos_aceptada_en timestamptz;

-- Se acepta una versión con su fecha, o ninguna de las dos.
ALTER TABLE usuarios
  ADD CONSTRAINT usuarios_politica_datos_chk
  CHECK ((politica_datos_version IS NULL) = (politica_datos_aceptada_en IS NULL));

COMMENT ON COLUMN usuarios.contrasena_hash IS 'argon2id. NULL solo si la cuenta fue eliminada (estado = -1)';
COMMENT ON COLUMN usuarios.politica_datos_version IS 'Versión de la política de tratamiento de datos aceptada (Ley 1581)';
COMMENT ON COLUMN usuarios.politica_datos_aceptada_en IS 'Cuándo aceptó esa versión';
