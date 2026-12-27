-- Quita la segunda imagen de cada producto: la versión reducida (-512) es la misma foto.
-- Ejecutar una vez en la base (TiDB). Es seguro volver a ejecutarlo.
DELETE FROM producto_imagenes WHERE url LIKE '/img/fotos/%-512.webp';
