/**
 * scripts/quitar-dos-pasos.js
 * Último recurso si perdiste el teléfono Y los códigos de respaldo: quita la verificación en dos pasos de una cuenta.
 * Necesita acceso al servidor (docker). Después entra con tu contraseña y vuelve a activarla.
 * Uso: node scripts/quitar-dos-pasos.js <correo>
 * Variables opcionales del entorno: PG_CONTENEDOR (bufete-postgres), DB_USERNAME (postgres), DB_DATABASE (bufete_genesis).
 */
const { spawnSync } = require('child_process');

const correo = process.argv[2];
if (!correo) {
  console.error('Uso: node scripts/quitar-dos-pasos.js <correo>');
  process.exit(1);
}
const r = spawnSync(
  'docker',
  ['exec', '-i', process.env.PG_CONTENEDOR || 'bufete-postgres', 'psql', '-U', process.env.DB_USERNAME || 'postgres', '-d',
    process.env.DB_DATABASE || 'bufete_genesis', '-v', 'ON_ERROR_STOP=1', '-v', `correo=${correo}`, '-Atq'],
  { input: "DELETE FROM dos_pasos d USING usuarios u WHERE u.id = d.usuario_id AND lower(u.email) = lower(:'correo') RETURNING u.email;\n", encoding: 'utf8' },
);
if (r.status !== 0) {
  console.error(r.stderr || 'No se pudo conectar con la base');
  process.exit(1);
}
console.log(r.stdout.trim() ? `Verificación en dos pasos quitada: ${r.stdout.trim()}` : 'Esa cuenta no tenía la verificación en dos pasos.');
