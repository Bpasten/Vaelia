/**
 * Almacén de contadores para express-rate-limit guardado en MySQL.
 *
 * Por qué: en Vercel cada petición puede atenderla una instancia distinta, y la
 * memoria de una instancia no ve a las demás. Con el almacén en memoria un
 * atacante podía repartir sus intentos y el límite nunca se alcanzaba.
 * Aquí los contadores viven en la base de datos, compartida por todas las instancias.
 *
 * La clave se guarda como hash SHA-256 (no se almacena el correo ni la IP en claro).
 */
const crypto = require('crypto');
const { query } = require('../config/db');

class AlmacenMysql {
  constructor(prefijo, windowMs) {
    this.prefijo = prefijo;
    this.ventana = windowMs;
    this.localKeys = false; // el contador es compartido, no local a una instancia
  }

  clave(key) {
    return `${this.prefijo}:${crypto.createHash('sha256').update(String(key)).digest('hex')}`;
  }

  /** Suma una petición. Abre una ventana nueva cuando la anterior ya venció. */
  async increment(key) {
    const k = this.clave(key);
    const ahora = new Date();
    const fin = new Date(ahora.getTime() + this.ventana);
    // Upsert atómico: MySQL evalúa las asignaciones con los valores anteriores de la fila.
    await query(
      `INSERT INTO limites_peticiones (clave, hits, reinicia) VALUES (?, 1, ?)
       ON DUPLICATE KEY UPDATE hits = IF(reinicia <= ?, 1, hits + 1),
                               reinicia = IF(reinicia <= ?, ?, reinicia)`,
      [k, fin, ahora, ahora, fin],
    );
    const [fila] = await query('SELECT hits, reinicia FROM limites_peticiones WHERE clave = ?', [k]);
    // Limpieza ocasional de contadores vencidos
    if (Math.random() < 0.01) query('DELETE FROM limites_peticiones WHERE reinicia < ?', [ahora]).catch(() => {});
    return { totalHits: Number(fila.hits), resetTime: new Date(fila.reinicia) };
  }

  async decrement(key) {
    await query('UPDATE limites_peticiones SET hits = GREATEST(hits - 1, 0) WHERE clave = ?', [this.clave(key)]);
  }

  async resetKey(key) {
    await query('DELETE FROM limites_peticiones WHERE clave = ?', [this.clave(key)]);
  }

  async get(key) {
    const [fila] = await query('SELECT hits, reinicia FROM limites_peticiones WHERE clave = ?', [this.clave(key)]);
    return fila ? { totalHits: Number(fila.hits), resetTime: new Date(fila.reinicia) } : undefined;
  }
}

module.exports = { AlmacenMysql };
