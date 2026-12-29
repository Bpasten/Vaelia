/**
 * Panel de administración (solo rol "admin"; las rutas pasan por requiereAdmin):
 * resumen, catálogo (productos, variantes y stock) y pedidos (seguimiento de estado).
 *
 * Reglas:
 * - Un producto con pedidos no se borra: se desactiva, para conservar el historial.
 * - Una variante con pedidos no se quita: el pedido guarda una referencia a ella.
 * - Los pedidos solo avanzan un paso (pagado → en preparación → despachado → entregado).
 *   Las devoluciones de pagos se hacen en Webpay, no desde este panel.
 */
const { query, transaccion } = require('../config/db');
const HttpError = require('../utils/http-error');
const v = require('../utils/validar');
const { ESTADOS } = require('../utils/estados');

const TALLAS = ['S', 'M', 'L', 'XL', 'XXL'];
const OCASIONES = ['oficina', 'reunion', 'evento'];
const TRANSICIONES = { pagado: 'en_preparacion', en_preparacion: 'despachado', despachado: 'entregado' };
const NOMBRE_SIGUIENTE = { en_preparacion: 'En preparación', despachado: 'Despachado', entregado: 'Entregado' };

/** Entero dentro de un rango, o null si no es válido. Acepta números y textos numéricos. */
function entero(valor, min, max) {
  const n = typeof valor === 'string' && /^\s*\d+\s*$/.test(valor) ? Number(valor) : valor;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function slugificar(texto) {
  const base = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
  return base || 'producto';
}

async function slugDisponible(base, excluirId, conn = null) {
  const consulta = conn ? (sql, p) => conn.query(sql, p).then(([r]) => r) : query;
  for (let i = 0; i < 100; i++) {
    const candidato = i === 0 ? base : `${base}-${i + 1}`;
    const existe = await consulta('SELECT id FROM productos WHERE slug = ? AND id <> ?', [candidato, excluirId || 0]);
    if (!existe.length) return candidato;
  }
  throw new HttpError(409, 'No pudimos generar un enlace único para este producto. Cambia el nombre.');
}

// ---------- Resumen ----------

/** GET /api/admin/resumen */
async function resumen(_req, res) {
  const [k] = await query(
    `SELECT
       (SELECT COUNT(*) FROM productos WHERE activo = 1) AS productos_activos,
       (SELECT COUNT(*) FROM pedidos WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY) AS pedidos_24h,
       (SELECT COUNT(*) FROM pedidos WHERE estado IN ('pagado', 'en_preparacion')) AS por_preparar,
       (SELECT COALESCE(SUM(total), 0) FROM pedidos
          WHERE estado IN ('pagado', 'en_preparacion', 'despachado', 'entregado')
            AND created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY) AS ingresos_30d,
       (SELECT COUNT(*) FROM variantes v JOIN productos p ON p.id = v.producto_id
          WHERE p.activo = 1 AND v.stock <= 3) AS stock_bajo`,
  );
  const ultimos = await query(
    `SELECT codigo, nombre, apellido, total, estado, created_at FROM pedidos
     ORDER BY created_at DESC, id DESC LIMIT 8`,
  );
  // Ventas por día (hora de Chile) de los últimos 14 días, contando solo pedidos pagados
  const pagados = "('pagado', 'en_preparacion', 'despachado', 'entregado')";
  const recientes = await query(
    `SELECT total, created_at FROM pedidos WHERE estado IN ${pagados} AND created_at >= UTC_TIMESTAMP() - INTERVAL 15 DAY`);
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' });
  const ventas = Array.from({ length: 14 }, (_, i) => ({ fecha: dia.format(Date.now() - (13 - i) * 86400000), total: 0, pedidos: 0 }));
  const porFecha = new Map(ventas.map((d) => [d.fecha, d]));
  for (const p of recientes) {
    const d = porFecha.get(dia.format(p.created_at));
    if (d) { d.total += Number(p.total); d.pedidos += 1; }
  }
  const porEstado = await query('SELECT estado, COUNT(*) AS cantidad FROM pedidos GROUP BY estado');
  const stockBajo = await query(
    `SELECT v.id, v.talla, v.stock, co.nombre AS color, p.id AS producto_id, p.nombre,
            (SELECT pi.url FROM producto_imagenes pi WHERE pi.producto_id = p.id ORDER BY pi.orden, pi.id LIMIT 1) AS imagen
     FROM variantes v JOIN productos p ON p.id = v.producto_id JOIN colores co ON co.id = v.color_id
     WHERE p.activo = 1 AND v.stock <= 3 ORDER BY v.stock, p.nombre, v.id LIMIT 8`);
  const masVendidos = await query(
    `SELECT i.producto_nombre AS nombre, SUM(i.cantidad) AS unidades
     FROM pedido_items i JOIN pedidos p ON p.id = i.pedido_id
     WHERE p.estado IN ${pagados} AND p.created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY
     GROUP BY i.producto_nombre ORDER BY unidades DESC, nombre LIMIT 5`);
  res.json({
    ventas,
    por_estado: porEstado.map((e) => ({ estado: e.estado, estado_nombre: ESTADOS[e.estado], cantidad: Number(e.cantidad) })),
    stock_bajo: stockBajo.map((x) => ({ ...x, stock: Number(x.stock) })),
    mas_vendidos: masVendidos.map((x) => ({ nombre: x.nombre, unidades: Number(x.unidades) })),
    kpis: {
      productos_activos: Number(k.productos_activos),
      pedidos_24h: Number(k.pedidos_24h),
      por_preparar: Number(k.por_preparar),
      ingresos_30d: Number(k.ingresos_30d),
      stock_bajo: Number(k.stock_bajo),
    },
    ultimos_pedidos: ultimos.map((p) => ({ ...p, estado_nombre: ESTADOS[p.estado] })),
  });
}

// ---------- Catálogo para formularios ----------

/** GET /api/admin/catalogo — opciones para los selectores del formulario de producto */
async function catalogo(_req, res) {
  const categorias = await query('SELECT id, nombre, slug FROM categorias ORDER BY orden, id');
  const colores = await query('SELECT id, nombre, slug, hex FROM colores ORDER BY id');
  res.json({
    categorias, colores, tallas: TALLAS,
    ocasiones: OCASIONES.map((o) => ({ slug: o, nombre: { oficina: 'Oficina', reunion: 'Reunión', evento: 'Evento' }[o] })),
  });
}

// ---------- Productos (CRUD) ----------

/** GET /api/admin/productos?q=&estado=activo|inactivo */
async function listarProductos(req, res) {
  const donde = ['1 = 1'];
  const params = [];
  const q = v.texto(req.query.q).slice(0, 60);
  if (q) {
    donde.push('(p.nombre LIKE ? OR p.slug LIKE ?)');
    const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    params.push(like, like);
  }
  if (req.query.estado === 'activo') donde.push('p.activo = 1');
  if (req.query.estado === 'inactivo') donde.push('p.activo = 0');

  const filas = await query(
    `SELECT p.id, p.nombre, p.slug, p.precio, p.activo, p.destacado, p.ocasion, c.nombre AS categoria,
            (SELECT COALESCE(SUM(v.stock), 0) FROM variantes v WHERE v.producto_id = p.id) AS stock,
            (SELECT pi.url FROM producto_imagenes pi WHERE pi.producto_id = p.id ORDER BY pi.orden, pi.id LIMIT 1) AS imagen
     FROM productos p JOIN categorias c ON c.id = p.categoria_id
     WHERE ${donde.join(' AND ')}
     ORDER BY p.id DESC LIMIT 200`,
    params,
  );
  res.json({ productos: filas.map((p) => ({ ...p, stock: Number(p.stock), activo: Boolean(p.activo), destacado: Boolean(p.destacado) })) });
}

/** Lee un producto completo para el formulario de edición. */
async function leerProducto(id) {
  const [p] = await query('SELECT * FROM productos WHERE id = ?', [id]);
  if (!p) throw new HttpError(404, 'No encontramos este producto.');
  const variantes = await query(
    `SELECT v.id, v.color_id, co.nombre AS color_nombre, v.talla, v.stock, v.sku,
            EXISTS (SELECT 1 FROM pedido_items pi WHERE pi.variante_id = v.id) AS con_pedidos
     FROM variantes v JOIN colores co ON co.id = v.color_id
     WHERE v.producto_id = ? ORDER BY co.id, CASE v.talla WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 WHEN 'XL' THEN 4 ELSE 5 END`,
    [id],
  );
  const imagenes = await query(
    'SELECT color_id, url, alt, orden FROM producto_imagenes WHERE producto_id = ? ORDER BY color_id, orden, id',
    [id],
  );
  return {
    id: p.id,
    nombre: p.nombre,
    slug: p.slug,
    descripcion: p.descripcion,
    materiales: p.materiales,
    cuidados: p.cuidados,
    precio: p.precio,
    categoria_id: p.categoria_id,
    ocasion: p.ocasion,
    destacado: Boolean(p.destacado),
    activo: Boolean(p.activo),
    variantes: variantes.map((x) => ({ ...x, stock: Number(x.stock), con_pedidos: Boolean(x.con_pedidos) })),
    imagenes,
  };
}

/** GET /api/admin/productos/:id */
async function detalleProducto(req, res) {
  const id = entero(Number(req.params.id), 1, 2147483647);
  if (!id) throw new HttpError(404, 'No encontramos este producto.');
  res.json({ producto: await leerProducto(id) });
}

/** Valida el formulario completo de producto. Lanza 422 con los errores por campo. */
async function validarProducto(body) {
  const campos = {};
  const nombre = v.texto(body.nombre);
  const descripcion = v.texto(body.descripcion);
  const materiales = v.texto(body.materiales);
  const cuidados = v.texto(body.cuidados);
  const precio = entero(body.precio, 1000, 10000000);
  const categoriaId = entero(body.categoria_id, 1, 2147483647);
  const ocasion = OCASIONES.includes(body.ocasion) ? body.ocasion : null;

  if (nombre.length < 2 || nombre.length > 80) campos.nombre = 'El nombre debe tener entre 2 y 80 caracteres.';
  if (descripcion.length < 10 || descripcion.length > 2000) campos.descripcion = 'La descripción debe tener entre 10 y 2000 caracteres.';
  if (materiales.length < 2 || materiales.length > 255) campos.materiales = 'Indica los materiales (máximo 255 caracteres).';
  if (cuidados.length < 2 || cuidados.length > 255) campos.cuidados = 'Indica los cuidados (máximo 255 caracteres).';
  if (precio === null) campos.precio = 'El precio debe ser un número entero en pesos (mínimo $1.000).';
  if (categoriaId === null) campos.categoria_id = 'Selecciona una categoría.';
  else {
    const [cat] = await query('SELECT id FROM categorias WHERE id = ?', [categoriaId]);
    if (!cat) campos.categoria_id = 'La categoría no existe.';
  }
  if (!ocasion) campos.ocasion = 'Selecciona una ocasión.';

  // Variantes: color + talla + stock
  const variantesEntrada = Array.isArray(body.variantes) ? body.variantes : [];
  const variantes = [];
  const combos = new Set();
  let errorVariantes = null;
  if (!variantesEntrada.length) errorVariantes = 'Agrega al menos una talla con stock.';
  if (variantesEntrada.length > 60) errorVariantes = 'Demasiadas variantes (máximo 60).';
  for (const x of variantesEntrada.slice(0, 60)) {
    const colorId = entero(x?.color_id, 1, 2147483647);
    const talla = TALLAS.includes(x?.talla) ? x.talla : null;
    const stock = entero(x?.stock, 0, 9999);
    const id = x?.id ? entero(x.id, 1, 2147483647) : null;
    if (colorId === null || !talla || stock === null) { errorVariantes = 'Revisa color, talla y stock de cada variante (stock entre 0 y 9999).'; break; }
    const clave = `${colorId}-${talla}`;
    if (combos.has(clave)) { errorVariantes = 'Hay una talla repetida para el mismo color.'; break; }
    combos.add(clave);
    variantes.push({ id, color_id: colorId, talla, stock });
  }
  if (!errorVariantes && variantes.length) {
    const colorIds = [...new Set(variantes.map((x) => x.color_id))];
    const existentes = await query('SELECT id FROM colores WHERE id IN (?)', [colorIds]);
    if (existentes.length !== colorIds.length) errorVariantes = 'Uno de los colores no existe.';
  }
  if (errorVariantes) campos.variantes = errorVariantes;

  // Imágenes: URL https o ruta interna /img/... (no se suben archivos desde el panel)
  const imagenesEntrada = Array.isArray(body.imagenes) ? body.imagenes : [];
  const imagenes = [];
  for (const [i, x] of imagenesEntrada.slice(0, 60).entries()) {
    const url = v.texto(x?.url);
    if (!url) continue;
    const valida = /^https:\/\/[^\s]+$/.test(url) || /^\/img\/[^\s]+$/.test(url);
    if (!valida || url.length > 255) { campos.imagenes = 'Las imágenes deben ser una dirección https:// o una ruta /img/ (máximo 255 caracteres).'; break; }
    const colorId = x?.color_id ? entero(x.color_id, 1, 2147483647) : null;
    imagenes.push({ color_id: colorId, url, alt: (v.texto(x?.alt) || nombre).slice(0, 160), orden: i });
  }

  if (Object.keys(campos).length) throw new HttpError(422, 'Revisa los campos marcados.', campos);
  return {
    datos: {
      nombre, descripcion, materiales, cuidados, precio, categoria_id: categoriaId, ocasion,
      destacado: body.destacado ? 1 : 0, activo: body.activo === false ? 0 : 1,
    },
    variantes,
    imagenes,
  };
}

/** POST /api/admin/productos */
async function crearProducto(req, res) {
  const { datos, variantes, imagenes } = await validarProducto(req.body || {});
  const slug = await slugDisponible(slugificar(datos.nombre), null);

  const id = await transaccion(async (conn) => {
    const [r] = await conn.query(
      `INSERT INTO productos (categoria_id, nombre, slug, descripcion, materiales, cuidados, precio, ocasion, destacado, activo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [datos.categoria_id, datos.nombre, slug, datos.descripcion, datos.materiales, datos.cuidados,
        datos.precio, datos.ocasion, datos.destacado, datos.activo],
    );
    await guardarVariantesEImagenes(conn, r.insertId, variantes, imagenes);
    return r.insertId;
  });
  res.status(201).json({ producto: await leerProducto(id) });
}

/** Guarda variantes (crea, actualiza o quita) e imágenes dentro de una transacción. */
async function guardarVariantesEImagenes(conn, productoId, variantes, imagenes) {
  const [existentes] = await conn.query('SELECT id FROM variantes WHERE producto_id = ?', [productoId]);
  const idsExistentes = existentes.map((e) => e.id);
  const idsNuevos = new Set(variantes.filter((x) => x.id).map((x) => x.id));

  // Variantes que ya no están en el formulario
  const quitar = idsExistentes.filter((id) => !idsNuevos.has(id));
  if (quitar.length) {
    const [[{ usadas }]] = await conn.query('SELECT COUNT(*) AS usadas FROM pedido_items WHERE variante_id IN (?)', [quitar]);
    if (Number(usadas) > 0) throw new HttpError(409, 'Hay tallas que no puedes quitar porque tienen pedidos. Déjalas con stock 0.');
    await conn.query('DELETE FROM variantes WHERE id IN (?)', [quitar]);
  }

  try {
    for (const x of variantes) {
      if (x.id) {
        if (!idsExistentes.includes(x.id)) throw new HttpError(409, 'Una variante ya no existe. Recarga la página.');
        await conn.query('UPDATE variantes SET color_id = ?, talla = ?, stock = ? WHERE id = ? AND producto_id = ?',
          [x.color_id, x.talla, x.stock, x.id, productoId]);
      } else {
        await conn.query('INSERT INTO variantes (producto_id, color_id, talla, sku, stock) VALUES (?, ?, ?, ?, ?)',
          [productoId, x.color_id, x.talla, `VAE-${productoId}-C${x.color_id}-${x.talla}`, x.stock]);
      }
    }
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Dos variantes quedaron con el mismo color y talla. Revisa la tabla de tallas.');
    throw err;
  }

  // Imágenes: se reemplazan completas (no tienen pedidos asociados)
  await conn.query('DELETE FROM producto_imagenes WHERE producto_id = ?', [productoId]);
  for (const im of imagenes) {
    await conn.query('INSERT INTO producto_imagenes (producto_id, color_id, url, alt, orden) VALUES (?, ?, ?, ?, ?)',
      [productoId, im.color_id, im.url, im.alt, im.orden]);
  }
}

/** PUT /api/admin/productos/:id */
async function actualizarProducto(req, res) {
  const id = entero(Number(req.params.id), 1, 2147483647);
  if (!id) throw new HttpError(404, 'No encontramos este producto.');
  const [actual] = await query('SELECT id FROM productos WHERE id = ?', [id]);
  if (!actual) throw new HttpError(404, 'No encontramos este producto.');
  const { datos, variantes, imagenes } = await validarProducto(req.body || {});

  await transaccion(async (conn) => {
    // El slug no cambia al editar el nombre: los enlaces existentes deben seguir funcionando
    await conn.query(
      `UPDATE productos SET categoria_id = ?, nombre = ?, descripcion = ?, materiales = ?, cuidados = ?,
         precio = ?, ocasion = ?, destacado = ?, activo = ? WHERE id = ?`,
      [datos.categoria_id, datos.nombre, datos.descripcion, datos.materiales, datos.cuidados,
        datos.precio, datos.ocasion, datos.destacado, datos.activo, id],
    );
    await guardarVariantesEImagenes(conn, id, variantes, imagenes);
  });
  res.json({ producto: await leerProducto(id) });
}

/** DELETE /api/admin/productos/:id — borra si nunca se vendió; si tiene pedidos, lo desactiva. */
async function eliminarProducto(req, res) {
  const id = entero(Number(req.params.id), 1, 2147483647);
  if (!id) throw new HttpError(404, 'No encontramos este producto.');
  const accion = await transaccion(async (conn) => {
    const [[p]] = await conn.query('SELECT id FROM productos WHERE id = ? FOR UPDATE', [id]);
    if (!p) throw new HttpError(404, 'No encontramos este producto.');
    const [[{ vendidas }]] = await conn.query(
      'SELECT COUNT(*) AS vendidas FROM pedido_items pi JOIN variantes v ON v.id = pi.variante_id WHERE v.producto_id = ?', [id]);
    if (Number(vendidas) > 0) {
      await conn.query('UPDATE productos SET activo = 0 WHERE id = ?', [id]);
      return 'desactivado';
    }
    await conn.query('DELETE FROM productos WHERE id = ?', [id]); // variantes e imágenes se borran en cascada
    return 'eliminado';
  });
  res.json({ accion });
}

/** PATCH /api/admin/variantes/:id — cambio rápido de stock */
async function actualizarStock(req, res) {
  const id = entero(Number(req.params.id), 1, 2147483647);
  const stock = entero(req.body?.stock, 0, 9999);
  if (!id) throw new HttpError(404, 'No encontramos esta variante.');
  if (stock === null) throw new HttpError(422, 'Revisa los campos marcados.', { stock: 'El stock debe ser un número entre 0 y 9999.' });
  const r = await query('UPDATE variantes SET stock = ? WHERE id = ?', [stock, id]);
  if (!r.affectedRows) throw new HttpError(404, 'No encontramos esta variante.');
  res.json({ ok: true, stock });
}

// ---------- Pedidos ----------

/** GET /api/admin/pedidos?estado=&q= */
async function listarPedidos(req, res) {
  const donde = ['1 = 1'];
  const params = [];
  if (Object.keys(ESTADOS).includes(req.query.estado)) { donde.push('p.estado = ?'); params.push(req.query.estado); }
  const q = v.texto(req.query.q).slice(0, 60);
  if (q) {
    donde.push('(p.codigo LIKE ? OR p.email LIKE ? OR p.apellido LIKE ?)');
    const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    params.push(like, like, like);
  }
  const filas = await query(
    `SELECT p.codigo, p.nombre, p.apellido, p.email, p.total, p.estado, p.tipo_despacho, p.created_at,
            (SELECT COALESCE(SUM(cantidad), 0) FROM pedido_items WHERE pedido_id = p.id) AS unidades
     FROM pedidos p WHERE ${donde.join(' AND ')}
     ORDER BY p.created_at DESC, p.id DESC LIMIT 200`,
    params,
  );
  res.json({
    pedidos: filas.map((p) => ({ ...p, unidades: Number(p.unidades), estado_nombre: ESTADOS[p.estado], siguiente: TRANSICIONES[p.estado] || null })),
  });
}

/** GET /api/admin/pedidos/:codigo */
async function detallePedido(req, res) {
  const codigo = v.texto(req.params.codigo).slice(0, 26);
  const [p] = await query('SELECT * FROM pedidos WHERE codigo = ?', [codigo]);
  if (!p) throw new HttpError(404, 'No encontramos este pedido.');
  const items = await query(
    'SELECT producto_nombre, color_nombre, talla, precio_unitario, cantidad, subtotal FROM pedido_items WHERE pedido_id = ?', [p.id]);
  const historial = await query(
    'SELECT estado, nota, created_at FROM pedido_historial WHERE pedido_id = ? ORDER BY created_at, id', [p.id]);
  const [pago] = await query(
    'SELECT estado, authorization_code, card_last4, payment_type_code, installments_number, transaction_date FROM pagos WHERE pedido_id = ? ORDER BY id DESC LIMIT 1',
    [p.id]);
  res.json({
    pedido: {
      codigo: p.codigo, estado: p.estado, estado_nombre: ESTADOS[p.estado], created_at: p.created_at,
      cliente: { nombre: p.nombre, apellido: p.apellido, email: p.email, telefono: p.telefono, con_cuenta: Boolean(p.usuario_id) },
      despacho: { tipo: p.tipo_despacho, region: p.region, comuna: p.comuna, calle: p.calle, depto: p.depto, referencia: p.referencia },
      subtotal: p.subtotal, costo_envio: p.costo_envio, total: p.total,
      items, historial: historial.map((h) => ({ ...h, estado_nombre: ESTADOS[h.estado] || h.estado })),
      pago: pago || null,
      siguiente: TRANSICIONES[p.estado] || null,
    },
  });
}

/** POST /api/admin/pedidos/:codigo/avanzar — pasa el pedido al siguiente estado */
async function avanzarPedido(req, res) {
  const codigo = v.texto(req.params.codigo).slice(0, 26);
  const nota = v.texto(req.body?.nota).slice(0, 200);
  const nuevo = await transaccion(async (conn) => {
    const [[p]] = await conn.query('SELECT id, estado FROM pedidos WHERE codigo = ? FOR UPDATE', [codigo]);
    if (!p) throw new HttpError(404, 'No encontramos este pedido.');
    const siguiente = TRANSICIONES[p.estado];
    if (!siguiente) throw new HttpError(409, `Este pedido no se puede avanzar desde "${ESTADOS[p.estado]}".`);
    await conn.query('UPDATE pedidos SET estado = ? WHERE id = ? AND estado = ?', [siguiente, p.id, p.estado]);
    await conn.query('INSERT INTO pedido_historial (pedido_id, estado, nota) VALUES (?, ?, ?)',
      [p.id, siguiente, nota || `Actualizado por administración: ${NOMBRE_SIGUIENTE[siguiente]}.`]);
    return siguiente;
  });
  res.json({ estado: nuevo, estado_nombre: ESTADOS[nuevo] });
}

module.exports = {
  resumen, catalogo,
  listarProductos, detalleProducto, crearProducto, actualizarProducto, eliminarProducto, actualizarStock,
  listarPedidos, detallePedido, avanzarPedido,
};
