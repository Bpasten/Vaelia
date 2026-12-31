const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
require('../entorno');
const { firmarSesion, sesionOpcional, requiereSesion } = require('../../src/middlewares/auth');

// Base falsa: la sesión consulta el rol y la contraseña vigentes
const db = require('../../src/config/db');
let fila = { rol: 'cliente', password_hash: 'hash-1' };
db.query = async () => (fila ? [fila] : []);
const usuario = { id: 7, rol: 'cliente', password_hash: 'hash-1' };

// Respuesta falsa que guarda la cookie para poder leerla
const resFalsa = () => {
  const r = { cookies: {}, cookie(nombre, valor) { this.cookies[nombre] = valor; return this; } };
  return r;
};

describe('sesión con JWT en cookie', () => {
  test('firmarSesion guarda una cookie que sesionOpcional lee', async () => {
    const res = resFalsa();
    firmarSesion(res, usuario);
    const req = { cookies: { vaelia_sesion: res.cookies.vaelia_sesion } };
    await sesionOpcional(req, {}, () => {});
    assert.deepEqual(req.usuario, { id: 7, rol: 'cliente' });
  });

  test('un token alterado se ignora sin romper la petición', async () => {
    const res = resFalsa();
    firmarSesion(res, usuario);
    const alterado = res.cookies.vaelia_sesion.slice(0, -2) + 'xx';
    const req = { cookies: { vaelia_sesion: alterado } };
    let llamado = false;
    await sesionOpcional(req, {}, () => { llamado = true; });
    assert.equal(req.usuario, null);
    assert.equal(llamado, true);
  });

  test('si la contraseña cambió, la sesión anterior deja de valer', async () => {
    const res = resFalsa();
    firmarSesion(res, usuario);
    fila = { rol: 'cliente', password_hash: 'hash-2' };
    const req = { cookies: { vaelia_sesion: res.cookies.vaelia_sesion } };
    await sesionOpcional(req, {}, () => {});
    assert.equal(req.usuario, null);
    fila = { rol: 'cliente', password_hash: 'hash-1' };
  });

  test('una administradora debe volver a entrar pasadas 8 horas', async (t) => {
    const res = resFalsa();
    firmarSesion(res, usuario); // sesión de 7 días que después recibe el rol admin
    fila = { rol: 'admin', password_hash: 'hash-1' };
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 9 * 3600 * 1000 });
    const req = { cookies: { vaelia_sesion: res.cookies.vaelia_sesion } };
    await sesionOpcional(req, {}, () => {});
    assert.equal(req.usuario, null);
    fila = { rol: 'cliente', password_hash: 'hash-1' };
  });

  test('requiereSesion bloquea sin sesión con 401', () => {
    let error;
    requiereSesion({ usuario: null }, {}, (e) => { error = e; });
    assert.equal(error.status, 401);
  });
});
