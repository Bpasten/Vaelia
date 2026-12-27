/**
 * Exporta TODA la base de datos de Vaelia a archivos JSON (una carpeta con un archivo por tabla).
 * Sirve para migrar a otra base (por ejemplo MongoDB). No modifica nada en la base.
 *
 * Uso (con las mismas variables DB_* del .env, apuntando a la base que quieras exportar):
 *   npm run db:exportar
 *
 * Resultado: exports/<fecha-hora>/  con
 *   - <tabla>.json  (todas las filas, con sus IDs originales)
 *   - manifest.json (cantidad de filas por tabla y fecha de exportación)
 *
 * ¡Atención! Las carpetas exports/ contienen datos de clientas (nombres, correos,
 * teléfonos, direcciones y pedidos). No las subas al repositorio ni las compartas.
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const nombreBD = process.env.DB_NAME || 'vaelia';
if (!/^[A-Za-z0-9_]+$/.test(nombreBD)) throw new Error('DB_NAME solo puede tener letras, números y guion bajo.');

/** Convierte valores de MySQL a algo que JSON puede guardar sin perder información. */
function aJson(valor) {
  if (valor instanceof Date) return valor.toISOString();
  if (Buffer.isBuffer(valor)) return valor.toString('base64');
  return valor;
}

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: nombreBD,
    ssl: process.env.DB_SSL === 'true' ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: false,
  });
  await conn.query("SET time_zone = '+00:00'");

  const [tablas] = await conn.query(
    'SELECT TABLE_NAME AS tabla FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = ? ORDER BY TABLE_NAME',
    [nombreBD, 'BASE TABLE'],
  );

  const marca = new Date().toISOString().replace(/[:.]/g, '-');
  const destino = path.join(__dirname, '..', 'exports', marca);
  fs.mkdirSync(destino, { recursive: true });

  const manifest = { base: nombreBD, exportado_en: new Date().toISOString(), tablas: {} };
  for (const { tabla } of tablas) {
    const [filas] = await conn.query(`SELECT * FROM \`${tabla}\``);
    const limpias = filas.map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, aJson(v)])));
    fs.writeFileSync(path.join(destino, `${tabla}.json`), JSON.stringify(limpias, null, 2), 'utf8');
    manifest.tablas[tabla] = limpias.length;
    console.log(`  ${tabla}: ${limpias.length} filas`);
  }
  fs.writeFileSync(path.join(destino, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  await conn.end();

  console.log(`\n✓ Exportación lista en: ${destino}`);
})().catch((err) => {
  console.error('✗ Error al exportar:', err.message);
  process.exit(1);
});
