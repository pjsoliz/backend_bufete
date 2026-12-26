/**
 * scripts/respaldo.js
 * Respaldo completo: base de datos (pg_dump -Fc dentro del contenedor Docker) y carpeta de documentos.
 *
 * Destino: <RESPALDO_DIR>/<AAAA-MM-DD>/auto_<HHmm>/  con  bd.dump  y  documentos/
 * Conserva solo los últimos 14 respaldos `auto_*` (los `antes_NNN.dump` manuales no se tocan).
 *
 * Uso:   node scripts/respaldo.js
 * Variables de ENTORNO opcionales (este script NO lee ni copia el archivo .env):
 *   RESPALDO_DIR        carpeta destino                (por defecto <carpeta del usuario>/bufete-respaldos)
 *   RESPALDO_CONSERVAR  cuántos respaldos auto_ guardar (14)
 *   MIGRAR_CONTENEDOR   contenedor de PostgreSQL        (bufete-postgres)
 *   DB_USERNAME         usuario de la base               (postgres)
 *   DB_DATABASE         base de datos                    (bufete_genesis)
 *   DOCUMENTOS_DIR      carpeta de documentos del caso   (../almacenamiento/documentos, hermana del repo)
 * Si tu DOCUMENTOS_DIR del .env es otra carpeta, defínela también como variable de entorno (o en la tarea programada).
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DESTINO = process.env.RESPALDO_DIR || path.join(os.homedir(), 'bufete-respaldos');
const CONSERVAR = Math.max(1, Number(process.env.RESPALDO_CONSERVAR) || 14);
const CONTENEDOR = process.env.MIGRAR_CONTENEDOR || 'bufete-postgres';
const USUARIO = process.env.DB_USERNAME || 'postgres';
const BASE = process.env.DB_DATABASE || 'bufete_genesis';
const DOCUMENTOS = process.env.DOCUMENTOS_DIR || path.join(__dirname, '..', '..', 'almacenamiento', 'documentos');

const dos = (n) => String(n).padStart(2, '0');

function marcaDeTiempo() {
  const d = new Date();
  return {
    dia: `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`,
    hora: `${dos(d.getHours())}${dos(d.getMinutes())}`,
  };
}

function volcarBase(archivo) {
  return new Promise((resolve, reject) => {
    const salida = fs.createWriteStream(archivo);
    const proceso = spawn('docker', ['exec', CONTENEDOR, 'pg_dump', '-U', USUARIO, '-Fc', BASE], {
      env: { ...process.env, MSYS_NO_PATHCONV: '1' },
    });
    let errores = '';
    proceso.stderr.on('data', (c) => (errores += c));
    proceso.stdout.pipe(salida);
    proceso.on('error', reject);
    proceso.on('close', (codigo) => {
      salida.end();
      if (codigo !== 0) return reject(new Error(`pg_dump falló (${codigo}): ${errores.trim()}`));
      resolve();
    });
  });
}

/** Comprueba que el volcado se puede leer (pg_restore --list dentro del contenedor). */
function verificarVolcado(archivo) {
  const r = spawnSync('docker', ['exec', '-i', CONTENEDOR, 'pg_restore', '--list'], {
    input: fs.readFileSync(archivo),
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
  });
  return r.status === 0 && r.stdout.length > 0;
}

function carpetasAuto() {
  const lista = [];
  if (!fs.existsSync(DESTINO)) return lista;
  for (const dia of fs.readdirSync(DESTINO)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) continue;
    for (const sub of fs.readdirSync(path.join(DESTINO, dia))) {
      if (/^auto_\d{4}(_\d{2})?$/.test(sub)) lista.push(path.join(DESTINO, dia, sub));
    }
  }
  return lista.sort();
}

function podar() {
  const todas = carpetasAuto();
  const sobran = todas.slice(0, Math.max(0, todas.length - CONSERVAR));
  for (const carpeta of sobran) {
    fs.rmSync(carpeta, { recursive: true, force: true });
    const padre = path.dirname(carpeta);
    if (fs.readdirSync(padre).length === 0) fs.rmdirSync(padre);
    console.log(`Respaldo antiguo eliminado: ${carpeta}`);
  }
}

async function main() {
  const { dia, hora } = marcaDeTiempo();
  let carpeta = path.join(DESTINO, dia, `auto_${hora}`);
  if (fs.existsSync(carpeta)) carpeta += `_${dos(new Date().getSeconds())}`;
  fs.mkdirSync(carpeta, { recursive: true });

  const dump = path.join(carpeta, 'bd.dump');
  console.log(`Respaldando la base ${BASE} en ${dump} ...`);
  await volcarBase(dump);
  if (fs.statSync(dump).size < 1024 || !verificarVolcado(dump)) {
    throw new Error('El volcado de la base está vacío o no se puede leer: no se conserva este respaldo.');
  }

  if (fs.existsSync(DOCUMENTOS)) {
    fs.cpSync(DOCUMENTOS, path.join(carpeta, 'documentos'), { recursive: true });
    console.log(`Documentos copiados desde ${DOCUMENTOS}`);
  } else {
    console.warn(`AVISO: no existe la carpeta de documentos (${DOCUMENTOS}). Si usas otra, define DOCUMENTOS_DIR.`);
  }

  podar();
  console.log(`\nRespaldo completo en ${carpeta}`);
  console.log(
    'IMPORTANTE: este respaldo NO incluye el .env ni ANONIMIZACION_CLAVE. Guarda esa clave por separado y en un lugar\n' +
      'seguro: sin ella los mapas de seudónimos cifrados no se pueden descifrar.',
  );
}

main().catch((e) => {
  console.error(`\nError en el respaldo: ${e.message}`);
  process.exit(1);
});
