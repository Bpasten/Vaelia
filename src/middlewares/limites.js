/**
 * Limitación de solicitudes en endpoints sensibles (express-rate-limit).
 * Los endpoints sensibles usan un almacén en MySQL compartido entre instancias;
 * el límite general de la API queda en memoria para no escribir en la base por cada petición.
 */
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { AlmacenMysql } = require('./almacen-limites');

const MIN = 60 * 1000;

const base = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // En las pruebas automáticas (NODE_ENV=test) no se limita, para poder crear muchas cuentas
  skip: () => process.env.NODE_ENV === 'test',
  handler: (_req, res, _next, opciones) => res.status(opciones.statusCode).json({ error: opciones.message }),
};

const compartido = (prefijo, windowMs) => new AlmacenMysql(prefijo, windowMs);

// Intentos fallidos de inicio de sesión: 10 cada 15 minutos por IP
const limiteLogin = rateLimit({
  ...base,
  windowMs: 15 * MIN,
  limit: 10,
  skipSuccessfulRequests: true,
  store: compartido('login-ip', 15 * MIN),
  message: 'Demasiados intentos. Espera unos minutos antes de volver a intentar.',
});

// Intentos fallidos contra una misma cuenta: 20 cada 15 minutos, sin importar la IP.
// Frena ataques distribuidos que prueban muchas IP contra un mismo correo.
const limiteLoginCuenta = rateLimit({
  ...base,
  windowMs: 15 * MIN,
  limit: 20,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return email ? `cuenta:${email}` : `ip:${ipKeyGenerator(req.ip)}`;
  },
  store: compartido('login-cuenta', 15 * MIN),
  message: 'Demasiados intentos para esta cuenta. Espera unos minutos antes de volver a intentar.',
});

// Contraseña actual equivocada al cambiarla: 5 intentos cada 15 minutos por cuenta
const limiteClave = rateLimit({
  ...base,
  windowMs: 15 * MIN,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `usuario:${req.usuario.id}`,
  store: compartido('clave-cuenta', 15 * MIN),
  message: 'Demasiados intentos. Espera unos minutos antes de volver a intentar.',
});

// Creación de cuentas: 5 por hora por IP
const limiteRegistro = rateLimit({
  ...base,
  windowMs: 60 * MIN,
  limit: 5,
  store: compartido('registro-ip', 60 * MIN),
  message: 'Se crearon demasiadas cuentas desde esta conexión. Intenta más tarde.',
});

// Inicio de pagos: 15 cada 15 minutos por IP
const limiteCheckout = rateLimit({
  ...base,
  windowMs: 15 * MIN,
  limit: 15,
  store: compartido('checkout-ip', 15 * MIN),
  message: 'Demasiados intentos de pago seguidos. Espera unos minutos.',
});

// Suscripciones al boletín: 10 por hora por IP
const limiteNewsletter = rateLimit({
  ...base,
  windowMs: 60 * MIN,
  limit: 10,
  store: compartido('newsletter-ip', 60 * MIN),
  message: 'Demasiados intentos desde esta conexión. Intenta más tarde.',
});

// Límite general de la API (en memoria: freno por instancia, sin costo de base de datos)
const limiteApi = rateLimit({
  ...base,
  windowMs: MIN,
  limit: 300,
  message: 'Demasiadas solicitudes. Intenta nuevamente en un momento.',
});

module.exports = { limiteClave, limiteLogin, limiteLoginCuenta, limiteRegistro, limiteCheckout, limiteNewsletter, limiteApi };
