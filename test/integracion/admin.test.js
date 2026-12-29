const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const h = require('../helpers');

before(() => h.iniciar());
after(() => h.cerrar());

/** Cuenta con rol admin (se promueve directo en la base, igual que scripts/crear-admin.js). */
async function crearAdmin() {
  const cuenta = await h.crearCuenta();
  await h.query("UPDATE usuarios SET rol = 'admin' WHERE id = ?", [cuenta.id]);
  return cuenta;
}

/** Cuerpo válido de producto con dos tallas y una foto. */
function cuerpoProducto(extra = {}) {
  return {
    nombre: `Blusa de prueba ${h.unico('p').slice(-8)}`,
    categoria_id: 1,
    ocasion: 'oficina',
    precio: 19990,
    descripcion: 'Blusa de prueba para verificar el panel de administración.',
    materiales: '100% algodón',
    cuidados: 'Lavar a mano',
    activo: true,
    destacado: false,
    variantes: [
      { color_id: 1, talla: 'S', stock: 4 },
      { color_id: 1, talla: 'M', stock: 6 },
    ],
    imagenes: [{ color_id: 1, url: 'https://ejemplo.cl/foto.webp', alt: 'Foto de prueba' }],
    ...extra,
  };
}

/** Crea un pedido pagado directamente en la base, con una variante del producto. */
async function pedidoPagado(varianteId, precio) {
  const codigo = `VAE-T${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const r = await h.query(
    `INSERT INTO pedidos (codigo, public_id, usuario_id, nombre, apellido, email, telefono, tipo_despacho,
       region, comuna, calle, subtotal, costo_envio, total, estado)
     VALUES (?, ?, NULL, 'Ana', 'Pérez', ?, '+56912345678', 'domicilio', 'Metropolitana de Santiago',
       'Providencia', 'Av. Prueba 123', ?, 0, ?, 'pagado')`,
    [codigo, crypto.randomBytes(16).toString('hex'), h.unico('compra'), precio, precio],
  );
  await h.query('INSERT INTO pedido_items (pedido_id, variante_id, producto_nombre, color_nombre, talla, precio_unitario, cantidad, subtotal) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
    [r.insertId, varianteId, 'Prueba', 'Negro', 'S', precio, precio]);
  return codigo;
}

describe('acceso al panel: solo administradoras', () => {
  test('sin sesión responde 401', async () => {
    const r = await h.api('/admin/resumen');
    assert.equal(r.status, 401);
  });

  test('una clienta normal responde 403 en todas las rutas de administración', async () => {
    const cliente = await h.crearCuenta();
    const rutas = [
      ['GET', '/admin/resumen'], ['GET', '/admin/productos'], ['GET', '/admin/pedidos'],
      ['POST', '/admin/productos'], ['DELETE', '/admin/productos/1'], ['PATCH', '/admin/variantes/1'],
    ];
    for (const [metodo, ruta] of rutas) {
      const r = await h.api(ruta, { metodo, cuerpo: metodo === 'GET' ? undefined : {}, cookie: cliente.cookie });
      assert.equal(r.status, 403, `${metodo} ${ruta} debe ser 403 para clientes`);
    }
  });

  test('la administradora ve el resumen con indicadores', async () => {
    const admin = await crearAdmin();
    const r = await h.api('/admin/resumen', { cookie: admin.cookie });
    assert.equal(r.status, 200);
    for (const clave of ['productos_activos', 'pedidos_24h', 'por_preparar', 'ingresos_30d', 'stock_bajo']) {
      assert.equal(typeof r.datos.kpis[clave], 'number', clave);
    }
    assert.equal(r.datos.ventas.length, 14);
    for (const clave of ['por_estado', 'stock_bajo', 'mas_vendidos']) assert.ok(Array.isArray(r.datos[clave]), clave);
  });
});

describe('productos: crear, editar, stock y eliminar', () => {
  test('crear un producto guarda datos, tallas con stock y foto; el enlace se genera solo', async () => {
    const admin = await crearAdmin();
    const r = await h.api('/admin/productos', { metodo: 'POST', cuerpo: cuerpoProducto(), cookie: admin.cookie });
    assert.equal(r.status, 201);
    const p = r.datos.producto;
    assert.equal(p.variantes.length, 2);
    assert.equal(p.imagenes.length, 1);
    assert.match(p.slug, /^[a-z0-9-]+$/);
    const [fila] = await h.query('SELECT precio, activo FROM productos WHERE id = ?', [p.id]);
    assert.equal(fila.precio, 19990);
    assert.equal(fila.activo, 1);
  });

  test('editar cambia precio y stock, y quitar una talla sin pedidos la elimina', async () => {
    const admin = await crearAdmin();
    const creado = (await h.api('/admin/productos', { metodo: 'POST', cuerpo: cuerpoProducto(), cookie: admin.cookie })).datos.producto;
    const [talla1, talla2] = creado.variantes;

    const cuerpo = {
      ...cuerpoProducto({ precio: 22990, nombre: creado.nombre }),
      variantes: [{ id: talla1.id, color_id: 1, talla: 'S', stock: 0 }], // se quita la M
    };
    const r = await h.api(`/admin/productos/${creado.id}`, { metodo: 'PUT', cuerpo, cookie: admin.cookie });
    assert.equal(r.status, 200);
    assert.equal(r.datos.producto.precio, 22990);
    assert.equal(r.datos.producto.variantes.length, 1);
    assert.equal(r.datos.producto.variantes[0].stock, 0);
    const [q] = await h.query('SELECT id FROM variantes WHERE id = ?', [talla2.id]);
    assert.equal(q, undefined, 'la talla M se borró');
  });

  test('cambio rápido de stock acepta 0 y rechaza negativos', async () => {
    const admin = await crearAdmin();
    const creado = (await h.api('/admin/productos', { metodo: 'POST', cuerpo: cuerpoProducto(), cookie: admin.cookie })).datos.producto;
    const varianteId = creado.variantes[0].id;

    const ok = await h.api(`/admin/variantes/${varianteId}`, { metodo: 'PATCH', cuerpo: { stock: 12 }, cookie: admin.cookie });
    assert.equal(ok.status, 200);
    const [v] = await h.query('SELECT stock FROM variantes WHERE id = ?', [varianteId]);
    assert.equal(v.stock, 12);

    const mal = await h.api(`/admin/variantes/${varianteId}`, { metodo: 'PATCH', cuerpo: { stock: -3 }, cookie: admin.cookie });
    assert.equal(mal.status, 422);
    assert.ok(mal.datos.campos.stock);
  });

  test('un producto sin pedidos se elimina de verdad', async () => {
    const admin = await crearAdmin();
    const creado = (await h.api('/admin/productos', { metodo: 'POST', cuerpo: cuerpoProducto(), cookie: admin.cookie })).datos.producto;
    const r = await h.api(`/admin/productos/${creado.id}`, { metodo: 'DELETE', cookie: admin.cookie });
    assert.equal(r.datos.accion, 'eliminado');
    const [p] = await h.query('SELECT id FROM productos WHERE id = ?', [creado.id]);
    assert.equal(p, undefined);
  });

  test('un producto con pedidos NO se borra: se desactiva y el historial queda intacto', async () => {
    const admin = await crearAdmin();
    const creado = (await h.api('/admin/productos', { metodo: 'POST', cuerpo: cuerpoProducto(), cookie: admin.cookie })).datos.producto;
    const codigo = await pedidoPagado(creado.variantes[0].id, 19990);
    const r = await h.api(`/admin/productos/${creado.id}`, { metodo: 'DELETE', cookie: admin.cookie });
    assert.equal(r.datos.accion, 'desactivado');
    const [p] = await h.query('SELECT activo FROM productos WHERE id = ?', [creado.id]);
    assert.equal(p.activo, 0);
    const [pedido] = await h.query('SELECT codigo FROM pedidos WHERE codigo = ?', [codigo]);
    assert.ok(pedido, 'el pedido sigue existiendo');
  });

  test('no se puede quitar una talla que tiene pedidos', async () => {
    const admin = await crearAdmin();
    const creado = (await h.api('/admin/productos', { metodo: 'POST', cuerpo: cuerpoProducto(), cookie: admin.cookie })).datos.producto;
    await pedidoPagado(creado.variantes[0].id, 19990);
    const cuerpo = { ...cuerpoProducto({ nombre: creado.nombre }), variantes: [{ id: creado.variantes[1].id, color_id: 1, talla: 'M', stock: 1 }] };
    const r = await h.api(`/admin/productos/${creado.id}`, { metodo: 'PUT', cuerpo, cookie: admin.cookie });
    assert.equal(r.status, 409);
    assert.match(r.datos.error, /pedidos/);
  });
});

describe('productos: validaciones del servidor', () => {
  test('precio cero, categoría inexistente y ocasión inválida responden 422 por campo', async () => {
    const admin = await crearAdmin();
    const r = await h.api('/admin/productos', {
      metodo: 'POST', cookie: admin.cookie,
      cuerpo: cuerpoProducto({ precio: 0, categoria_id: 999999, ocasion: 'fiesta' }),
    });
    assert.equal(r.status, 422);
    assert.ok(r.datos.campos.precio);
    assert.ok(r.datos.campos.categoria_id);
    assert.ok(r.datos.campos.ocasion);
  });

  test('una foto con enlace javascript: o externo no http(s) se rechaza', async () => {
    const admin = await crearAdmin();
    const r = await h.api('/admin/productos', {
      metodo: 'POST', cookie: admin.cookie,
      cuerpo: cuerpoProducto({ imagenes: [{ color_id: 1, url: 'javascript:alert(1)', alt: 'x' }] }),
    });
    assert.equal(r.status, 422);
    assert.ok(r.datos.campos.imagenes);
  });

  test('la misma talla repetida para un color se rechaza', async () => {
    const admin = await crearAdmin();
    const r = await h.api('/admin/productos', {
      metodo: 'POST', cookie: admin.cookie,
      cuerpo: cuerpoProducto({ variantes: [{ color_id: 1, talla: 'S', stock: 1 }, { color_id: 1, talla: 'S', stock: 2 }] }),
    });
    assert.equal(r.status, 422);
    assert.ok(r.datos.campos.variantes);
  });

  test('un producto inexistente responde 404', async () => {
    const admin = await crearAdmin();
    const r = await h.api('/admin/productos/999999', { cookie: admin.cookie });
    assert.equal(r.status, 404);
  });
});

describe('pedidos: avanzar estado paso a paso', () => {
  test('pagado → en preparación → despachado → entregado, y luego no avanza más', async () => {
    const admin = await crearAdmin();
    const creado = (await h.api('/admin/productos', { metodo: 'POST', cuerpo: cuerpoProducto(), cookie: admin.cookie })).datos.producto;
    const codigo = await pedidoPagado(creado.variantes[0].id, 19990);

    for (const esperado of ['en_preparacion', 'despachado', 'entregado']) {
      const r = await h.api(`/admin/pedidos/${codigo}/avanzar`, { metodo: 'POST', cuerpo: { nota: 'Prueba' }, cookie: admin.cookie });
      assert.equal(r.status, 200);
      assert.equal(r.datos.estado, esperado);
    }
    const fin = await h.api(`/admin/pedidos/${codigo}/avanzar`, { metodo: 'POST', cuerpo: {}, cookie: admin.cookie });
    assert.equal(fin.status, 409);

    const historial = await h.query('SELECT estado FROM pedido_historial WHERE pedido_id = (SELECT id FROM pedidos WHERE codigo = ?) ORDER BY id', [codigo]);
    assert.deepEqual(historial.map((x) => x.estado), ['en_preparacion', 'despachado', 'entregado']);
  });

  test('un pedido pendiente de pago no se puede avanzar desde el panel', async () => {
    const admin = await crearAdmin();
    const codigo = `VAE-P${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    await h.query(
      `INSERT INTO pedidos (codigo, public_id, nombre, apellido, email, telefono, tipo_despacho, subtotal, costo_envio, total, estado)
       VALUES (?, ?, 'Ana', 'Pérez', 'a@prueba.cl', '+56912345678', 'domicilio', 1000, 0, 1000, 'pendiente_pago')`,
      [codigo, crypto.randomBytes(16).toString('hex')],
    );
    const r = await h.api(`/admin/pedidos/${codigo}/avanzar`, { metodo: 'POST', cuerpo: {}, cookie: admin.cookie });
    assert.equal(r.status, 409);
  });

  test('el detalle del pedido muestra cliente, despacho e historial', async () => {
    const admin = await crearAdmin();
    const creado = (await h.api('/admin/productos', { metodo: 'POST', cuerpo: cuerpoProducto(), cookie: admin.cookie })).datos.producto;
    const codigo = await pedidoPagado(creado.variantes[0].id, 19990);
    const r = await h.api(`/admin/pedidos/${codigo}`, { cookie: admin.cookie });
    assert.equal(r.status, 200);
    assert.equal(r.datos.pedido.cliente.nombre, 'Ana');
    assert.equal(r.datos.pedido.siguiente, 'en_preparacion');
    assert.equal(r.datos.pedido.items.length, 1);
  });
});
