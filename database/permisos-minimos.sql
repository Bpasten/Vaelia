-- =============================================================
--  VAELIA · Usuario de la aplicación con permisos mínimos
--  La aplicación solo necesita leer y escribir datos, nunca cambiar la estructura.
--  Ejecutar como administrador de la base (NO desde la aplicación).
--  Reemplaza CAMBIAR_ESTA_CLAVE por una contraseña larga y guárdala solo en
--  las variables de entorno de Vercel (DB_PASSWORD).
-- =============================================================

CREATE USER IF NOT EXISTS 'vaelia_app'@'%' IDENTIFIED BY 'CAMBIAR_ESTA_CLAVE';

-- Solo DML sobre la base de Vaelia: sin DROP, ALTER, CREATE ni GRANT.
GRANT SELECT, INSERT, UPDATE, DELETE ON vaelia.* TO 'vaelia_app'@'%';

-- Para los scripts de mantenimiento (db:setup, migraciones) usa otro usuario
-- administrador que NO se guarde en Vercel.
