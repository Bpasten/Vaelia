/**
 * Convierte una cuenta ya registrada en administradora.
 * No hay forma de hacerlo desde la web: así solo quien tenga acceso a la base puede crear admins.
 *
 * Uso (con las variables DB_* del .env de la base que corresponda):
 *   node scripts/crear-admin.js correo@ejemplo.cl
 */
require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');

(async () => {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error('Indica el correo de la cuenta: node scripts/crear-admin.js correo@ejemplo.cl');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'vaelia',
    ssl: process.env.DB_SSL === 'true' ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
  });
  const [r] = await conn.query("UPDATE usuarios SET rol = 'admin' WHERE email = ?", [email]);
  await conn.end();
  if (!r.affectedRows) throw new Error(`No existe una cuenta con el correo ${email}. Regístrala primero en la tienda.`);
  console.log(`✓ ${email} ahora es administradora. Debe cerrar sesión y volver a entrar.`);
})().catch((err) => {
  console.error('✗', err.message);
  process.exit(1);
});
