/**
 * scripts/importar-norma.js
 * Importa una norma desde un archivo de texto al corpus legal (tablas `normas` y `norma_articulos`).
 *
 * Uso:
 *   node scripts/importar-norma.js <archivo.txt> --norma "Ley 603" --fuente "<url oficial>"
 *        [--numero 603] [--fecha 2014-11-19] [--no-vigente] [--ficticia] [--dry-run] [--estricto]
 *
 * - Reconoce los encabezados «ARTÍCULO 210.», «Artículo 210.-» y «Art. 210» al comienzo de una línea
 *   (opcionalmente «(Epígrafe).» a continuación). «210 bis», «210 ter» y «210 quáter» también.
 * - Acepta sufijos «210 bis», «210 ter», «210 quáter» y de letra con guion («12-A»; se guarda como «12 a»).
 * - Es idempotente: vuelve a importar el mismo archivo sin duplicar (inserta o actualiza por norma y artículo).
 * - Si un artículo aparece repetido en el archivo, gana el último y se avisa.
 * - `--estricto` exige numeración estrictamente creciente (12, 12 bis, 12-A, 13...): con un artículo repetido o fuera
 *   de orden aborta SIN guardar nada (el modo normal solo avisa y gana el último).
 * - `--dry-run` solo analiza el archivo y muestra el resumen, sin tocar la base.
 * - `--ficticia` marca la norma como inventada para pruebas.
 * La base se alcanza como en los demás scripts: `docker exec <contenedor> psql` (PG_CONTENEDOR, DB_DATABASE,
 * DB_USERNAME con los mismos valores por defecto). El texto oficial lo aporta el usuario (Gaceta Oficial de Bolivia).
 */
const fs = require('fs');
const { execFileSync } = require('child_process');

const PG_CONTENEDOR = process.env.PG_CONTENEDOR || 'bufete-postgres';
const PG_BASE = process.env.DB_DATABASE || 'bufete_genesis';
const PG_USUARIO = process.env.DB_USERNAME || 'postgres';

const ENCABEZADO =
  /^\s*(?:ART[ÍI]CULO|ART\.?)\s+(\d{1,4}(?:[ -]?(?:bis|ter|qu[aá]ter)|-(?-i:[A-Z]))?)\s*[°º]?\s*(?=$|[.\-–—:)(])[.\-–—:)]*\s*(.*)$/i;

/** «210 BIS» / «210-bis» -> «210 bis». */
function normalizarNumero(n) {
  return n.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-\s]+/g, ' ').trim();
}

/**
 * Con --estricto: devuelve los números que rompen la numeración creciente: un artículo repetido, un número base
 * menor que el anterior o el artículo base después de uno con sufijo del mismo número (12 bis, 12). Entre sufijos
 * distintos del mismo número (bis, ter, A, B) no se impone orden.
 */
function fueraDeOrden(secuencia) {
  const malos = [];
  const vistos = new Set();
  let base = -1;
  let conSufijo = false;
  for (const numero of secuencia) {
    const [b, sufijo] = numero.split(' ');
    const n = Number(b);
    if (vistos.has(numero) || n < base || (n === base && !sufijo && conSufijo)) {
      malos.push(numero);
      continue;
    }
    vistos.add(numero);
    if (n > base) conSufijo = false;
    base = n;
    if (sufijo) conSufijo = true;
  }
  return malos;
}

/** Separa el texto en artículos. Devuelve { articulos: [{numero, epigrafe, texto}], repetidos: [numero], secuencia: [numero], ignoradas }. */
function separarArticulos(contenido) {
  const lineas = contenido.replace(/\r\n?/g, '\n').split('\n');
  const porNumero = new Map();
  const repetidos = [];
  const secuencia = [];
  let actual = null;
  let ignoradas = 0;
  const cerrar = () => {
    if (!actual) return;
    const texto = actual.cuerpo.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    secuencia.push(actual.numero);
    if (porNumero.has(actual.numero)) repetidos.push(actual.numero);
    porNumero.set(actual.numero, { numero: actual.numero, epigrafe: actual.epigrafe, texto });
    actual = null;
  };
  for (const linea of lineas) {
    const m = ENCABEZADO.exec(linea);
    if (m) {
      cerrar();
      let resto = m[2].trim();
      let epigrafe = null;
      const ep = /^\(([^)]{1,300})\)\s*[.\-–—:]*\s*(.*)$/.exec(resto);
      if (ep) {
        epigrafe = ep[1].trim();
        resto = ep[2].trim();
      }
      actual = { numero: normalizarNumero(m[1]), epigrafe, cuerpo: resto ? [resto] : [] };
    } else if (actual) {
      actual.cuerpo.push(linea);
    } else if (linea.trim()) {
      ignoradas++;
    }
  }
  cerrar();
  return { articulos: [...porNumero.values()], repetidos, secuencia, ignoradas };
}

/** Literal SQL de texto (standard_conforming_strings activo): comillas duplicadas y sin NUL. */
const lit = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/\u0000/g, '').replace(/'/g, "''")}'`);

function argumentos(argv) {
  const opts = { archivo: null, norma: null, fuente: null, numero: null, fecha: null, vigente: true, ficticia: false, dryRun: false, estricto: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const siguiente = () => {
      if (i + 1 >= argv.length) throw new Error(`Falta el valor de ${a}`);
      return argv[++i];
    };
    if (a === '--norma') opts.norma = siguiente();
    else if (a === '--fuente') opts.fuente = siguiente();
    else if (a === '--numero') opts.numero = siguiente();
    else if (a === '--fecha') opts.fecha = siguiente();
    else if (a === '--no-vigente') opts.vigente = false;
    else if (a === '--ficticia') opts.ficticia = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--estricto') opts.estricto = true;
    else if (a.startsWith('--')) throw new Error(`Opción desconocida: ${a}`);
    else if (!opts.archivo) opts.archivo = a;
    else throw new Error(`Argumento inesperado: ${a}`);
  }
  if (!opts.archivo || !opts.norma) {
    throw new Error('Uso: node scripts/importar-norma.js <archivo.txt> --norma "Ley 603" --fuente "<url oficial>" [--dry-run]');
  }
  if (opts.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(opts.fecha)) throw new Error('--fecha debe ser AAAA-MM-DD');
  if (!opts.numero) {
    const n = /(\d+(?:\.\d+)*)/.exec(opts.norma);
    opts.numero = n ? n[1] : null;
  }
  return opts;
}

function ejecutarSql(sql) {
  return execFileSync(
    'docker',
    ['exec', '-i', PG_CONTENEDOR, 'psql', '-q', '-U', PG_USUARIO, '-d', PG_BASE, '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|'],
    { input: sql, encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' }, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 },
  );
}

function main() {
  const o = argumentos(process.argv.slice(2));
  const { articulos, repetidos, secuencia, ignoradas } = separarArticulos(fs.readFileSync(o.archivo, 'utf8'));
  if (o.estricto) {
    const malos = fueraDeOrden(secuencia);
    if (repetidos.length > 0 || malos.length > 0) {
      const lista = [...new Set([...repetidos, ...malos])].join(', ');
      throw new Error(`--estricto: numeración no creciente o artículo repetido (${lista}). No se guardó nada.`);
    }
  }
  for (const n of repetidos) console.warn(`AVISO: el artículo ${n} aparece repetido; se conserva el último.`);
  const vacios = articulos.filter((a) => !a.texto && !a.epigrafe).length;
  if (vacios) console.warn(`AVISO: ${vacios} artículo(s) sin texto.`);
  if (articulos.length === 0) throw new Error('No se encontró ningún artículo en el archivo.');

  console.log(`Norma: ${o.norma}${o.ficticia ? ' (FICTICIA, solo pruebas)' : ''}`);
  console.log(`Artículos encontrados: ${articulos.length} (repetidos: ${new Set(repetidos).size}; líneas previas ignoradas: ${ignoradas})`);
  console.log(`Primero: ${articulos[0].numero}; último: ${articulos[articulos.length - 1].numero}`);
  if (o.dryRun) {
    console.log('--dry-run: no se escribió nada en la base.');
    return;
  }

  const sql = [
    'SET standard_conforming_strings = on;',
    'BEGIN;',
    `INSERT INTO normas (nombre, numero, fecha, vigente, fuente_oficial, ficticia)
       VALUES (${lit(o.norma)}, ${lit(o.numero)}, ${o.fecha ? lit(o.fecha) : 'NULL'}, ${o.vigente}, ${lit(o.fuente)}, ${o.ficticia})
     ON CONFLICT (nombre) DO UPDATE SET numero = EXCLUDED.numero, fecha = EXCLUDED.fecha, vigente = EXCLUDED.vigente,
       fuente_oficial = EXCLUDED.fuente_oficial, ficticia = EXCLUDED.ficticia, updated_at = CURRENT_TIMESTAMP;`,
    ...articulos.map(
      (a) => `WITH i AS (
        INSERT INTO norma_articulos (norma_id, numero_articulo, epigrafe, texto)
        SELECT id, ${lit(a.numero)}, ${lit(a.epigrafe)}, ${lit(a.texto)} FROM normas WHERE nombre = ${lit(o.norma)}
        ON CONFLICT (norma_id, numero_articulo) DO UPDATE SET epigrafe = EXCLUDED.epigrafe, texto = EXCLUDED.texto, updated_at = CURRENT_TIMESTAMP
        RETURNING (xmax = 0)::int AS nuevo
      ) SELECT 'art', nuevo FROM i;`,
    ),
    'COMMIT;',
  ].join('\n');
  const salida = ejecutarSql(sql);
  const filas = salida.split('\n').filter((l) => l.startsWith('art|'));
  const nuevos = filas.filter((l) => l === 'art|1').length;
  console.log(`Importado: ${nuevos} artículo(s) nuevo(s), ${filas.length - nuevos} actualizado(s).`);
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { separarArticulos, fueraDeOrden, argumentos };
