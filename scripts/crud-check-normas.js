/**
 * scripts/crud-check-normas.js
 * Verifica el corpus legal (Fase 5): importación idempotente con una norma FICTICIA (marcada como tal), tres formas
 * de encabezado, sufijos «6 bis» y «12-A», artículo repetido (gana el último y se avisa), --dry-run sin escritura, --estricto (aborta sin guardar nada con un artículo repetido), --numero sin punto final, búsqueda de texto completo
 * en español (raíces, comillas, exclusión), extracto en texto plano con « », validación de `q` (2 a 200),
 * acceso por rol y `verificarCita` contra las filas importadas. Borra la norma ficticia al terminar.
 * Requisitos: migración 006_normas.sql aplicada, `npm run build` hecho (usa dist/ para verificarCita) y
 * `docker exec bufete-postgres psql` disponible (el importador y las consultas lo usan).
 * Uso (con el backend corriendo): node scripts/crud-check-normas.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { request, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const PG_CONTENEDOR = process.env.PG_CONTENEDOR || 'bufete-postgres';
const PG_BASE = process.env.DB_DATABASE || 'bufete_genesis';
const PG_USUARIO = process.env.DB_USERNAME || 'postgres';
const NORMA = 'ZZ-CHECK Ley Ficticia 99999';
const FUENTE = 'https://example.invalid/norma-ficticia';

function sql(consulta) {
  try {
    const salida = execFileSync(
      'docker',
      ['exec', PG_CONTENEDOR, 'psql', '-U', PG_USUARIO, '-d', PG_BASE, '-At', '-F', '\u001f', '-c', consulta],
      { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' }, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return salida.split('\n').filter(Boolean).map((l) => l.split('\u001f'));
  } catch {
    return null;
  }
}

const TEXTO = `NORMA FICTICIA PARA PRUEBAS (no es una ley real)

ARTÍCULO 1. (Objeto). La presente norma ficticia regula el zzquimera de las zzpensiones entre las partes.
ARTÍCULO 2.- (Pensión). La zzpensión de asistencia se fijará según la necesidad del beneficiario
y las posibilidades de quien debe darla.
Artículo 3.- Texto sin epígrafe: el juez podrá ordenar zzmedidas de protección provisionales.
Art. 4
Cuerpo del artículo cuatro: queda prohibido el uso de datos reales en las pruebas.
Artículo 5 de la presente norma se menciona dentro del cuerpo del artículo cuatro y no es un encabezado.
ARTÍCULO 2. (Pensión repetida). Esta versión del artículo dos reemplaza a la anterior: zzpensiones y alimentos.
ARTÍCULO 6 bis. (Medidas). Las zzmedidas provisionales duran hasta la sentencia.
ARTÍCULO 12-A. (Adicional). Esta disposición adicional zzcomplementa a las anteriores.
`;

/** Mismo contenido pero sin repetidos y en orden creciente: es válido con --estricto. */
const TEXTO_ORDENADO = TEXTO.replace(/^ARTÍCULO 2\. \(Pensión repetida\).*\n/m, '');

function importar(archivo, ...extra) {
  const r = spawnSync(
    process.execPath,
    [path.join(__dirname, 'importar-norma.js'), archivo, '--norma', NORMA, '--fuente', FUENTE, '--numero', '99999', '--ficticia', ...extra],
    { encoding: 'utf8' },
  );
  return { codigo: r.status, salida: r.stdout || '', avisos: r.stderr || '' };
}

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zz-norma-')), 'norma-ficticia.txt');
  fs.writeFileSync(archivo, TEXTO, 'utf8');
  const cuenta = () => {
    const f = sql(`SELECT count(*) FROM norma_articulos a JOIN normas n ON n.id = a.norma_id WHERE n.nombre = '${NORMA}'`);
    return f ? Number(f[0][0]) : null;
  };
  try {
    if (sql('SELECT 1') === null) {
      console.log('⚠️  Sin acceso a la base (docker): el script necesita psql en el contenedor.');
      throw new Error('Sin acceso a la base de datos');
    }
    sql(`DELETE FROM normas WHERE nombre = '${NORMA}'`);

    console.log('\n--- Importador ---');
    let i = importar(archivo, '--dry-run');
    ok(i.codigo === 0 && /Art[ií]culos encontrados: 6 /.test(i.salida), `--dry-run encuentra 6 artículos distintos (${i.salida.split('\n')[1]})`);
    ok(/art[ií]culo 2 aparece repetido/.test(i.avisos), 'avisa del artículo repetido');
    ok(cuenta() === 0 && sql(`SELECT 1 FROM normas WHERE nombre = '${NORMA}'`).length === 0, '--dry-run no escribe nada');
    // --estricto: el texto trae el artículo 2 repetido, así que aborta y no guarda nada.
    i = importar(archivo, '--estricto');
    ok(i.codigo === 1 && /--estricto/.test(i.avisos) && /No se guardó nada/.test(i.avisos), '--estricto con un artículo repetido -> sale con 1 y avisa');
    ok(cuenta() === 0 && sql(`SELECT 1 FROM normas WHERE nombre = '${NORMA}'`).length === 0, '--estricto abortado: no se escribió nada (ni la norma ni los artículos)');
    const ordenado = path.join(path.dirname(archivo), 'norma-ordenada.txt');
    fs.writeFileSync(ordenado, TEXTO_ORDENADO, 'utf8');
    i = importar(ordenado, '--estricto', '--dry-run');
    ok(i.codigo === 0 && /Art[ií]culos encontrados: 6 /.test(i.salida), '--estricto con numeración creciente (1, 2, 3, 4, 6 bis, 12-A) -> pasa');
    const desordenado = path.join(path.dirname(archivo), 'norma-desordenada.txt');
    fs.writeFileSync(desordenado, 'Artículo 3. Tres.\nArtículo 2. Dos.\n', 'utf8');
    i = importar(desordenado, '--estricto', '--dry-run');
    ok(i.codigo === 1, '--estricto con numeración que retrocede (3, 2) -> aborta');
    const { argumentos } = require('./importar-norma');
    ok(argumentos(['x.txt', '--norma', 'Ley 603.']).numero === '603' && argumentos(['x.txt', '--norma', 'Ley 1.234 de 2020']).numero === '1.234', '--numero por defecto: «603» (sin el punto final) y «1.234»');
    i = importar(archivo);
    ok(i.codigo === 0 && /6 art[ií]culo\(s\) nuevo\(s\), 0 actualizado/.test(i.salida), `primera importación: 6 nuevos (${i.salida.trim().split('\n').pop()})`);
    i = importar(archivo);
    ok(i.codigo === 0 && /0 art[ií]culo\(s\) nuevo\(s\), 6 actualizado/.test(i.salida), 'segunda importación: 0 nuevos, 6 actualizados (idempotente)');
    ok(cuenta() === 6, `quedan 6 artículos (obtenido ${cuenta()})`);
    const dos = sql(`SELECT epigrafe, texto FROM norma_articulos a JOIN normas n ON n.id = a.norma_id WHERE n.nombre = '${NORMA}' AND numero_articulo = '2'`);
    ok(dos && dos[0][0] === 'Pensión repetida', 'artículo repetido: gana el último');
    const cuatro = sql(`SELECT replace(texto, E'\\n', ' ') FROM norma_articulos a JOIN normas n ON n.id = a.norma_id WHERE n.nombre = '${NORMA}' AND numero_articulo = '4'`);
    ok(cuatro && cuatro[0][0].includes('Artículo 5 de la presente norma'), '«Artículo 5 de…» dentro del cuerpo no se toma por encabezado');
    const seis = sql(`SELECT 1 FROM norma_articulos a JOIN normas n ON n.id = a.norma_id WHERE n.nombre = '${NORMA}' AND numero_articulo = '6 bis'`);
    ok(seis && seis.length === 1, 'reconoce «ARTÍCULO 6 bis.»');
    const doce = sql(`SELECT epigrafe FROM norma_articulos a JOIN normas n ON n.id = a.norma_id WHERE n.nombre = '${NORMA}' AND numero_articulo = '12 a'`);
    ok(doce && doce.length === 1 && doce[0][0] === 'Adicional', 'reconoce «ARTÍCULO 12-A.» (se guarda como «12 a»)');
    const meta = sql(`SELECT ficticia, fuente_oficial, numero FROM normas WHERE nombre = '${NORMA}'`);
    ok(meta && meta[0][0] === 't' && meta[0][1] === FUENTE && meta[0][2] === '99999', 'la norma queda marcada como ficticia, con fuente y número');
    const sinArt = spawnSync(process.execPath, [path.join(__dirname, 'importar-norma.js'), path.join(os.tmpdir(), 'no-existe.txt'), '--norma', 'X'], { encoding: 'utf8' });
    ok(sinArt.status === 1, 'archivo inexistente -> salida 1');

    console.log('\n--- GET /normas/buscar ---');
    const buscar = (q, token) => request('GET', `/normas/buscar?q=${encodeURIComponent(q)}`, null, token);
    esperar(await buscar('zzquimera', null), 401, 'sin token');
    let r = await buscar('zzquimera', a.token);
    esperar(r, 200, 'abogado busca');
    const hit = Array.isArray(r.data) ? r.data.find((x) => x.norma === NORMA) : null;
    ok(hit && hit.articulo === '1' && hit.fuente === FUENTE && hit.numeroNorma === '99999' && hit.ficticia === true, 'devuelve norma, número de artículo, fuente y marca de ficticia');
    ok(hit && /«[^»]*zzquimera[^»]*»/i.test(hit.extracto), `el extracto resalta con « » (${hit && hit.extracto})`);
    ok(hit && !/<[^>]+>/.test(hit.extracto), 'el extracto es texto plano (sin HTML)');
    ok(hit && Object.keys(hit).sort().join() === 'articulo,epigrafe,extracto,ficticia,fuente,id,norma,normaId,numeroNorma,vigente', 'forma de cada resultado');
    r = await buscar('zzpensión', admin);
    ok(r.status === 200 && r.data.filter((x) => x.norma === NORMA).map((x) => x.articulo).sort().join() === '1,2', 'admin busca; «zzpensión» halla los artículos 1 y 2');
    r = await buscar('zzpensiones', a.token);
    ok(r.data.some((x) => x.norma === NORMA && x.articulo === '2'), 'la raíz en español une «zzpensiones» y «zzpensión»');
    r = await buscar('zzmedidas provisionales', a.token);
    ok(r.data.filter((x) => x.norma === NORMA).map((x) => x.articulo).sort().join() === '3,6 bis', 'varias palabras: artículos 3 y 6 bis');
    r = await buscar('"zzmedidas provisionales"', a.token);
    ok(r.data.filter((x) => x.norma === NORMA).map((x) => x.articulo).join() === '6 bis', 'frase entre comillas: solo el 6 bis (palabras contiguas)');
    r = await buscar('zzmedidas -sentencia', a.token);
    ok(r.data.filter((x) => x.norma === NORMA).map((x) => x.articulo).join() === '3', 'exclusión con «-»');
    r = await buscar('palabrainexistentezzz', a.token);
    ok(r.status === 200 && Array.isArray(r.data) && r.data.length === 0, 'sin coincidencias -> []');
    esperar(await buscar('a', a.token), 400, 'q de 1 carácter');
    esperar(await buscar('x'.repeat(201), a.token), 400, 'q de 201 caracteres');
    esperar(await request('GET', '/normas/buscar', null, a.token), 400, 'sin q');
    esperar(await buscar('x'.repeat(200), a.token), 200, 'q de 200 caracteres');
    esperar(await buscar('zz', a.token), 200, 'q de 2 caracteres');
    r = await buscar("'; DROP TABLE normas; --", a.token);
    ok(r.status === 200, 'texto con comillas y SQL no rompe la consulta (parámetros)');

    console.log('\n--- verificarCita (dist/) ---');
    let dist;
    try {
      dist = require('../dist/modules/normas/verificar-cita');
    } catch {
      console.log('⚠️  Falta dist/: ejecuta npm run build. verificarCita no probado.');
    }
    if (dist) {
      const corpus = {
        normas: async () => (sql('SELECT id, nombre, numero, vigente, fuente_oficial FROM normas') || []).map((f) => ({ id: f[0], nombre: f[1], numero: f[2] || null, vigente: f[3] === 't', fuente: f[4] || null })),
        articulo: async (id, n) => {
          const f = sql(`SELECT vigente FROM norma_articulos WHERE norma_id = '${id}' AND numero_articulo = '${n}'`);
          return f && f[0] ? { vigente: f[0][0] === 't' } : null;
        },
      };
      let v = await dist.verificarCita('Art. 2 de la ZZ-CHECK Ley Ficticia 99999', corpus);
      ok(v.estado === 'VERIFICADO' && v.norma === NORMA && v.articulo === '2' && v.vigente === true && v.fuente === FUENTE, 'cita existente -> VERIFICADO con norma, artículo, vigencia y fuente');
      v = await dist.verificarCita('Artículo 6 bis del ZZ-CHECK Ley Ficticia 99999', corpus);
      ok(v.estado === 'VERIFICADO' && v.articulo === '6 bis', '«Artículo 6 bis» -> VERIFICADO');
      v = await dist.verificarCita('Art. 12-A de la ZZ-CHECK Ley Ficticia 99999', corpus);
      ok(v.estado === 'VERIFICADO' && v.articulo === '12 a', '«Art. 12-A» -> VERIFICADO');
      v = await dist.verificarCita('Art. 77 de la ZZ-CHECK Ley Ficticia 99999', corpus);
      ok(v.estado === 'NO VERIFICADO' && v.motivo === 'articulo_no_encontrado', 'artículo inexistente -> NO VERIFICADO');
      v = await dist.verificarCita('Art. 1 de la Ley 1', corpus);
      ok(v.estado === 'NO VERIFICADO' && v.motivo === 'norma_no_encontrada', 'norma inexistente -> NO VERIFICADO');
      v = await dist.verificarCita('según la jurisprudencia', corpus);
      ok(v.estado === 'NO VERIFICADO' && v.motivo === 'formato_no_reconocido', 'texto sin formato de cita -> NO VERIFICADO');
    }
  } finally {
    sql(`DELETE FROM normas WHERE nombre = '${NORMA}'`);
    try {
      fs.rmSync(path.dirname(archivo), { recursive: true, force: true });
    } catch {
      /* limpieza de mejor esfuerzo */
    }
    const quedan = sql(`SELECT count(*) FROM normas WHERE nombre = '${NORMA}'`);
    ok(quedan !== null && quedan[0][0] === '0', 'la norma ficticia se borró (y sus artículos en cascada)');
  }
});
