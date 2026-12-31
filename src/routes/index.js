/** Rutas de la API REST (todas responden JSON, salvo el retorno de Webpay que redirige). */
const { Router } = require('express');
const { requiereSesion, requiereAdminVigente } = require('../middlewares/auth');
const { limiteClave, limiteLogin, limiteLoginCuenta, limiteRegistro, limiteCheckout, limiteNewsletter } = require('../middlewares/limites');
const { verificarConexion } = require('../config/db');

const productos = require('../controllers/productos.controller');
const auth = require('../controllers/auth.controller');
const cuenta = require('../controllers/cuenta.controller');
const checkout = require('../controllers/checkout.controller');
const webpay = require('../controllers/webpay.controller');
const pedidos = require('../controllers/pedidos.controller');
const newsletter = require('../controllers/newsletter.controller');
const admin = require('../controllers/admin.controller');

const r = Router();

r.get('/salud', async (_req, res) => {
  await verificarConexion();
  res.json({ ok: true, servicio: 'vaelia-api', fecha: new Date().toISOString() });
});

// Catálogo
r.get('/productos', productos.listar);
r.get('/productos/destacados', productos.destacados);
r.get('/productos/filtros', productos.filtros);
r.get('/productos/:slug', productos.detalle);

// Autenticación
r.post('/auth/registro', limiteRegistro, auth.registro);
r.post('/auth/login', limiteLogin, limiteLoginCuenta, auth.login);
r.post('/auth/logout', auth.logout);
r.get('/auth/yo', auth.yo);

// Mi cuenta
r.get('/cuenta', requiereSesion, cuenta.perfil);
r.put('/cuenta', requiereSesion, cuenta.actualizarPerfil);
r.put('/cuenta/direccion', requiereSesion, cuenta.actualizarDireccion);
r.put('/cuenta/password', requiereSesion, limiteClave, cuenta.cambiarPassword);
r.get('/cuenta/pedidos', requiereSesion, cuenta.misPedidos);
r.get('/cuenta/pedidos/:codigo', requiereSesion, cuenta.detallePedido);

// Carrito y checkout
r.get('/checkout/config', checkout.configuracion);
r.post('/checkout/cotizar', checkout.cotizar);
r.post('/checkout', limiteCheckout, checkout.iniciarPago);

// Webpay Plus redirige aquí al terminar (GET o POST)
r.all('/webpay/retorno', webpay.retorno);

// Confirmación
r.get('/pedidos/:publicId', pedidos.publico);

// Newsletter
r.post('/newsletter', limiteNewsletter, newsletter.suscribir);

// Panel de administración: todas las rutas exigen sesión y rol admin (en el servidor)
r.use('/admin', requiereSesion, requiereAdminVigente);
r.get('/admin/resumen', admin.resumen);
r.get('/admin/catalogo', admin.catalogo);
r.get('/admin/productos', admin.listarProductos);
r.post('/admin/productos', admin.crearProducto);
r.get('/admin/productos/:id', admin.detalleProducto);
r.put('/admin/productos/:id', admin.actualizarProducto);
r.delete('/admin/productos/:id', admin.eliminarProducto);
r.patch('/admin/variantes/:id', admin.actualizarStock);
r.get('/admin/pedidos', admin.listarPedidos);
r.get('/admin/pedidos/:codigo', admin.detallePedido);
r.post('/admin/pedidos/:codigo/avanzar', admin.avanzarPedido);

module.exports = r;
