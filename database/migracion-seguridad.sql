-- =============================================================
--  VAELIA · Migración de seguridad (no borra datos)
--  Ejecutar UNA vez en la base existente (TiDB o MySQL).
-- =============================================================

-- Contadores de límites de intentos (compartidos entre instancias del servidor)
CREATE TABLE IF NOT EXISTS limites_peticiones (
  clave       VARCHAR(120)  NOT NULL PRIMARY KEY,   -- prefijo + hash SHA-256 (no guarda correo ni IP)
  hits        INT UNSIGNED  NOT NULL DEFAULT 0,
  reinicia    DATETIME(3)   NOT NULL,
  KEY idx_limites_reinicia (reinicia)
) ENGINE=InnoDB;

-- Elimina la cuenta de prueba pública (camila@test.cl) si existe en la base.
-- Sus pedidos, si los hubiera, quedan sin usuario asociado.
DELETE FROM direcciones WHERE usuario_id IN (SELECT id FROM usuarios WHERE email = 'camila@test.cl');
UPDATE pedidos SET usuario_id = NULL WHERE usuario_id IN (SELECT id FROM usuarios WHERE email = 'camila@test.cl');
DELETE FROM usuarios WHERE email = 'camila@test.cl';
