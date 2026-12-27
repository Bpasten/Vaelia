const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('../helpers');
const { AlmacenMysql } = require('../../src/middlewares/almacen-limites');

before(() => h.iniciar());
after(() => h.cerrar());

describe('límites de intentos compartidos en la base de datos', () => {
  test('los contadores suman por clave y se reinician al vencer la ventana', async () => {
    const almacen = new AlmacenMysql('prueba-ventana', 300);
    const clave = h.unico('ip');
    assert.equal((await almacen.increment(clave)).totalHits, 1);
    assert.equal((await almacen.increment(clave)).totalHits, 2);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal((await almacen.increment(clave)).totalHits, 1, 'pasada la ventana empieza de nuevo');
  });

  test('dos instancias del servidor comparten el mismo contador (caso Vercel)', async () => {
    const instanciaA = new AlmacenMysql('prueba-compartido', 60_000);
    const instanciaB = new AlmacenMysql('prueba-compartido', 60_000);
    const clave = h.unico('ip');
    await instanciaA.increment(clave);
    await instanciaA.increment(clave);
    const r = await instanciaB.increment(clave);
    assert.equal(r.totalHits, 3, 'la segunda instancia ve las peticiones de la primera');
  });

  test('la clave se guarda con hash: ni el correo ni la IP quedan en claro', async () => {
    const almacen = new AlmacenMysql('prueba-hash', 60_000);
    const correo = h.unico('privado');
    await almacen.increment(correo);
    const [fila] = await h.query('SELECT clave FROM limites_peticiones WHERE clave LIKE ?', ['prueba-hash:%']);
    assert.ok(fila);
    assert.ok(!fila.clave.includes(correo), 'el correo no aparece en la tabla');
  });
});

describe('contraseñas: bcrypt solo usa 72 bytes', () => {
  test('una contraseña de más de 72 bytes (con tildes/ñ) responde 422', async () => {
    const clave = 'a1' + 'ñ'.repeat(36); // 38 caracteres, 74 bytes
    const r = await h.api('/auth/registro', {
      metodo: 'POST',
      cuerpo: { nombre: 'Ana', apellido: 'Pérez', email: h.unico('largo'), password: clave, confirmar: clave },
    });
    assert.equal(r.status, 422);
    assert.ok(r.datos.campos.password);
  });

  test('una contraseña de 72 bytes exactos sigue permitida', async () => {
    const clave = 'a1' + 'ñ'.repeat(35); // 72 bytes
    const r = await h.api('/auth/registro', {
      metodo: 'POST',
      cuerpo: { nombre: 'Ana', apellido: 'Pérez', email: h.unico('justo'), password: clave, confirmar: clave },
    });
    assert.equal(r.status, 201);
  });
});

describe('cuerpos de solicitud demasiado grandes', () => {
  test('más de 50 KB responde 413 con mensaje claro y sin detalles internos', async () => {
    const r = await h.api('/auth/login', {
      metodo: 'POST',
      cuerpo: { email: 'x@x.cl', password: 'x'.repeat(60_000) },
    });
    assert.equal(r.status, 413);
    assert.ok(!JSON.stringify(r.datos).includes('stack'));
  });
});
