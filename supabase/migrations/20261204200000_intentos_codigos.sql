-- =============================================================================
-- CASA EN ORDEN · Migración: intentos de los códigos de un solo uso (punto 2.4, D-52)
--
-- tokens_verificacion guarda los códigos de 6 dígitos para verificar el correo y recuperar la contraseña
-- (solo su HMAC por fila). Cada código admite como máximo 5 intentos fallidos: este contador los lleva.
-- El resto ya existe: tipo, token_hash, expira_en, usado_en (uso único) y estado 1/-1 (un código nuevo
-- deja el anterior del mismo tipo en -1).
-- =============================================================================

ALTER TABLE tokens_verificacion
  ADD COLUMN intentos smallint NOT NULL DEFAULT 0,
  ADD CONSTRAINT tokens_verificacion_intentos_chk CHECK (intentos >= 0);

COMMENT ON COLUMN tokens_verificacion.intentos IS 'Intentos fallidos con este código (máximo 5: al llegar, el código ya no se acepta)';
