const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const h = require('../helpers');

before(async () => { await h.iniciar(); });
after(async () => { await h.cerrar(); });

const nueva = 'OtraClave2027';

describe('cambiar contraseña', () => {
  test('exige la contraseña actual', async () => {
    const c = await h.crearCuenta();
    const r = await h.api('/cuenta/password', { metodo: 'PUT', cookie: c.cookie, cuerpo: { actual: 'Equivocada1', nueva, confirmar: nueva } });
    assert.equal(r.status, 422);
  });

  test('cambia la clave, mantiene esta sesión y cierra las anteriores', async () => {
    const c = await h.crearCuenta();
    const r = await h.api('/cuenta/password', { metodo: 'PUT', cookie: c.cookie, cuerpo: { actual: h.CLAVE_VALIDA, nueva, confirmar: nueva } });
    assert.equal(r.status, 200);
    assert.equal((await h.api('/cuenta', { cookie: c.cookie })).status, 401);
    assert.equal((await h.api('/cuenta', { cookie: r.cookie })).status, 200);
    const antes = await h.api('/auth/login', { metodo: 'POST', cuerpo: { email: c.email, password: h.CLAVE_VALIDA } });
    assert.equal(antes.status, 401);
    const despues = await h.api('/auth/login', { metodo: 'POST', cuerpo: { email: c.email, password: nueva } });
    assert.equal(despues.status, 200);
  });

  test('sin sesión responde 401', async () => {
    const r = await h.api('/cuenta/password', { metodo: 'PUT', cuerpo: {} });
    assert.equal(r.status, 401);
  });
});
