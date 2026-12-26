/**
 * scripts/migrar.js
 * Aplica en orden las migraciones pendientes de `migrations/` y las registra en `schema_migrations`.
 *
 * Uso:
 *   node scripts/migrar.js            -> aplica las pendientes
 *   node scripts/migrar.js --estado   -> solo muestra cuáles están aplicadas y cuáles pendientes
 *
 * Se conecta con `docker exec <contenedor> psql` (no necesita contraseñas ni leer el .env). Variables opcionales
 * del ENTORNO (no del .env): MIGRAR_CONTENEDOR (bufete-postgres), DB_USERNAME (postgres), DB_DATABASE (bufete_genesis).
 *
 * Primera ejecución: si la base ya tiene el esquema (tabla `usuarios`), se marcan como aplicadas las migraciones
 * 001 a 017 y también la 018 si ya tiene `usuarios.token_version`. En una base vacía hay que cargar antes `database.sql`.
 * Cada migración trae su propio BEGIN/COMMIT; el script se detiene al primer error.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const CONTENEDOR = process.env.MIGRAR_CONTENEDOR || 'bufete-postgres';
const USUARIO = process.env.DB_USERNAME || 'postgres';
const BASE = process.env.DB_DATABASE || 'bufete_genesis';
const DIR = path.join(__dirname, '..', 'migrations');
const ULTIMA_DE_LINEA_BASE = 17; // migraciones que toda base con esquema ya tiene

function psql(sql, { entrada } = {}) {
  const args = ['exec', '-i', CONTENEDOR, 'psql', '-U', USUARIO, '-d', BASE, '-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A'];
  if (entrada) args.push('-f', '-');
  else args.push('-c', sql);
  const r = spawnSync('docker', args, { input: entrada, encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql falló').trim());
  return r.stdout.trim();
}

function numeroDe(nombre) {
  return Number(nombre.slice(0, 3));
}

function main() {
  const soloEstado = process.argv.includes('--estado');
  const archivos = fs.readdirSync(DIR).filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();

  const existia = psql("SELECT to_regclass('public.schema_migrations') IS NOT NULL").startsWith('t');
  if (!existia) {
    if (soloEstado) {
      console.log('schema_migrations no existe todavía: ejecuta `node scripts/migrar.js` para crearla.');
      return;
    }
    psql(`CREATE TABLE schema_migrations (
            nombre      VARCHAR(255) PRIMARY KEY,
            aplicada_en TIMESTAMP NOT NULL DEFAULT NOW()
          )`);
    const hayEsquema = psql("SELECT to_regclass('public.usuarios') IS NOT NULL").startsWith('t');
    if (hayEsquema) {
      const tiene018 = psql(
        "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'usuarios' AND column_name = 'token_version')",
      ).startsWith('t');
      const base = archivos.filter((f) => numeroDe(f) <= ULTIMA_DE_LINEA_BASE || (tiene018 && numeroDe(f) === 18));
      for (const f of base) psql(`INSERT INTO schema_migrations (nombre) VALUES ('${f}') ON CONFLICT DO NOTHING`);
      console.log(`Base existente: ${base.length} migraciones marcadas como ya aplicadas.`);
    } else {
      console.log('La base no tiene esquema: carga primero database.sql (ver INSTALL.md).');
      process.exit(1);
    }
  }

  const aplicadas = new Set(psql('SELECT nombre FROM schema_migrations').split('\n').filter(Boolean));
  const pendientes = archivos.filter((f) => !aplicadas.has(f));
  for (const f of archivos) console.log(`${aplicadas.has(f) ? 'aplicada ' : 'PENDIENTE'}  ${f}`);
  if (soloEstado) return;
  if (pendientes.length === 0) {
    console.log('\nNo hay migraciones pendientes.');
    return;
  }

  for (const f of pendientes) {
    process.stdout.write(`\nAplicando ${f} ... `);
    const sql = fs.readFileSync(path.join(DIR, f), 'utf8');
    psql('', { entrada: sql });
    psql(`INSERT INTO schema_migrations (nombre) VALUES ('${f}') ON CONFLICT DO NOTHING`);
    console.log('ok');
  }
  console.log(`\n${pendientes.length} migración(es) aplicada(s).`);
}

try {
  main();
} catch (e) {
  console.error(`\nError: ${e.message}`);
  process.exit(1);
}
