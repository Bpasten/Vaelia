/**
 * Autenticación con JWT guardado en una cookie httpOnly
 * (el JavaScript del navegador no puede leerla → menos riesgo ante XSS).
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const HttpError = require('../utils/http-error');

const COOKIE = 'vaelia_sesion';

// La sesión de administración dura pocas horas; la de clientas, lo configurado (7 días)
const HORAS_ADMIN = 8;

const opcionesCookie = (horas = 7 * 24) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.produccion,
  path: '/',
  maxAge: horas * 60 * 60 * 1000,
});

/** Marca ligada a la contraseña actual: al cambiarla, las sesiones anteriores dejan de servir. */
const huella = (hash) => crypto.createHmac('sha256', config.jwt.secreto).update(hash || '').digest('base64url').slice(0, 16);

function firmarSesion(res, usuario) {
  const esAdmin = usuario.rol === 'admin';
  const token = jwt.sign({ sub: usuario.id, rol: usuario.rol, h: huella(usuario.password_hash) }, config.jwt.secreto, {
    expiresIn: esAdmin ? `${HORAS_ADMIN}h` : config.jwt.expira,
    algorithm: 'HS256',
  });
  res.cookie(COOKIE, token, opcionesCookie(esAdmin ? HORAS_ADMIN : undefined));
}

function cerrarSesion(res) {
  const { maxAge, ...resto } = opcionesCookie();
  res.clearCookie(COOKIE, resto);
}

/**
 * Si hay una sesión válida, deja req.usuario = { id, rol }. Nunca bloquea.
 * El rol se lee de la base, no del token. La sesión deja de valer si cambió la
 * contraseña, y una administradora debe volver a entrar pasadas HORAS_ADMIN.
 */
async function sesionOpcional(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  let datos;
  try {
    datos = jwt.verify(token, config.jwt.secreto, { algorithms: ['HS256'] });
  } catch {
    req.usuario = null; // token vencido o alterado: se ignora
    return next();
  }
  try {
    const [u] = await require('../config/db').query('SELECT rol, password_hash FROM usuarios WHERE id = ?', [Number(datos.sub)]);
    const vencidaAdmin = u?.rol === 'admin' && Date.now() / 1000 - datos.iat > HORAS_ADMIN * 3600;
    req.usuario = u && datos.h === huella(u.password_hash) && !vencidaAdmin ? { id: Number(datos.sub), rol: u.rol } : null;
    next();
  } catch (err) {
    next(err);
  }
}

/** Exige sesión iniciada. */
function requiereSesion(req, _res, next) {
  if (!req.usuario) return next(new HttpError(401, 'Debes iniciar sesión para continuar.'));
  next();
}

/** Exige rol de administradora (para el panel de gestión). */
function requiereAdmin(req, _res, next) {
  if (!req.usuario) return next(new HttpError(401, 'Debes iniciar sesión para continuar.'));
  if (req.usuario.rol !== 'admin') return next(new HttpError(403, 'No tienes permisos para esta acción.'));
  next();
}

/**
 * Verifica el rol en la base de datos en cada petición de administración.
 * El token guarda el rol al iniciar sesión; si se quita el permiso, el cambio
 * debe aplicar de inmediato y no esperar a que venza la sesión.
 */
async function requiereAdminVigente(req, _res, next) {
  try {
    if (!req.usuario) throw new HttpError(401, 'Debes iniciar sesión para continuar.');
    const [u] = await require('../config/db').query('SELECT rol FROM usuarios WHERE id = ?', [req.usuario.id]);
    if (!u || u.rol !== 'admin') throw new HttpError(403, 'No tienes permisos para esta acción.');
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { firmarSesion, cerrarSesion, sesionOpcional, requiereSesion, requiereAdmin, requiereAdminVigente };
