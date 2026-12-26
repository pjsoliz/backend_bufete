/**
 * scripts/crud-check-redaccion.js
 * Verifica la redacción con IA (Fase 7: agentes Redactor, Contraparte y Juez) con el proveedor FALSO y dos abogados:
 * - flujo completo con 2 vueltas (el juez exige correcciones en la vuelta 0 y no en la 1) y con 3 (escenario `exigente`);
 * - las tres tareas pasan por la guardia y la auditoría; `/ia/tareas` no devuelve su resultado; el agente no se lanza a mano;
 * - nada real en ia_tareas, ia_flujos, ia_borradores (partes de la IA) ni ia_auditoria; datos reales solo en el GET del dueño;
 * - instrucciones: vista previa anonimizada con huella (HMAC) que el abogado debe devolver (409 `instrucciones_cambiaron`);
 *   con un nombre del caso se anonimizan; con datos nuevos dan 422 `riesgo_residual`; 400 si pasan de 2000; cuerpo JSON > 512 kb: 413;
 * - escáner sobre el texto compuesto: un seudónimo inventado por la IA hace fallar el flujo (`riesgo_residual`);
 * - flujo fallido (`fallo`, `invalido`), límites 429 (1 por caso, 2 por usuario), una admisión da 404;
 * - verificador de citas: «Art. 999 de la Ley 603» no_verificada, un artículo vigente verificada y uno derogado derogada;
 * - versiones y edición, aprobar con y sin aceptar citas no verificadas, las aprobadas no se editan, una sola aprobada por flujo, descartar;
 * - flujos que no se quedan en curso: tarea completada sin resultado (error_proveedor) y flujo sin avance (tiempo_agotado);
 * - DOCX que supera el máximo: 413; citas del texto compuesto: solo se quitan las de normas del corpus y «Código» solo de una lista cerrada;
 * - `contenido_editado` nunca llega a la IA (marcador en el texto editado y revisión del código fuente);
 * - DOCX válido (PK, word/document.xml con el título, texto escapado) y sus cabeceras;
 * - un solo paso por vuelta (índice único) y retoma de un flujo cuya tarea ya terminó (espera hasta ~75 s);
 * - aislamiento entre dos abogados; auditoría de crear_flujo, ver/editar/aprobar/descartar_borrador y descargar_docx.
 * Todos los datos son inventados; crea registros "ZZ-CHECK ..." (también una norma ficticia en el corpus) y los borra.
 * Requisitos: migración 009_redaccion.sql aplicada, ANONIMIZACION_CLAVE en el servidor, IA_PROVEEDOR=falso y
 * NODE_ENV=development o test (cabecera x-ia-escenario), `npm run build` hecho (usa dist/ para validar el ZIP) y
 * `docker exec bufete-postgres psql`.
 * Uso: node scripts/crud-check-redaccion.js [--sin-retoma]
 * Códigos de salida: 0 todo bien, 1 fallos, 2 el servidor no tiene ANONIMIZACION_CLAVE.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
// El mismo límite que usa el servidor (IA_TAREAS_POR_USUARIO).
const POR_USUARIO = Number(process.env.IA_TAREAS_POR_USUARIO) || 5;
const { request, subirArchivo, descargar, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const PG_CONTENEDOR = process.env.PG_CONTENEDOR || 'bufete-postgres';
const PG_BASE = process.env.DB_DATABASE || 'bufete_genesis';
const PG_USUARIO = process.env.DB_USERNAME || 'postgres';
const DIR_DOCUMENTOS =
  process.env.DOCUMENTOS_DIR || path.resolve(__dirname, '..', '..', 'almacenamiento', 'documentos');
const BASE_API = process.env.API_BASE_URL || 'http://localhost:3000/api';
const SIN_RETOMA = process.argv.includes('--sin-retoma');
const ID_FALSO = '00000000-0000-4000-8000-000000000000';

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
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

// Documento ficticio de divorcio (todo inventado). La palabra «zzredaccionprueba» (rara, repetida) hace que los
// artículos de la norma ficticia de esta prueba salgan primero en la búsqueda del corpus.
const TEXTO =
  'Demanda de divorcio y asistencia familiar. Yo, Marcelina Quispe Mamani, con C.I. 7654321 LP, con domicilio en Calle Los Pinos Nº 120, zona Sopocachi, teléfono 71234567, correo marcelina.quispe.zz@example.com, demando a mi esposo Ernesto Condori Vargas, con C.I. 5432109 LP, con teléfono 78901234. Nos casamos el 15 de mayo de 2012. De nuestro matrimonio nacieron dos hijos: la menor Lucía Condori Quispe, de 9 años, y el menor Mateo Condori Quispe, de 6 años. Desde el 3 de febrero de 2023 vivimos separados. El demandado percibe un salario de Bs 6.500 mensuales y no cumple con la asistencia familiar. Solicito el divorcio y una asistencia familiar de Bs 2.500 mensuales para mis hijos. Presento esta demanda ante el Juzgado Público de Familia Nº 3 de La Paz, causa Nº 1234/2023. Se invoca la zzredaccionprueba del divorcio y de la asistencia familiar; la zzredaccionprueba es clave en este asunto: zzredaccionprueba.\n';
const VALORES_REALES = [
  'marcelina', 'quispe', 'mamani', 'ernesto', 'condori', 'vargas', 'lucía', 'lucia', 'mateo', '7654321', '5432109',
  '71234567', '78901234', 'marcelina.quispe.zz@example.com', 'sopocachi', 'los pinos', '15 de mayo', '3 de febrero',
  '6.500', '2.500', 'juzgado público de familia', '1234/2023',
];
const NOMBRES_REALES = ['marcelina', 'ernesto', 'lucía', 'lucia', 'mateo'];
const NORMA = 'ZZ-CHECK Ley de redaccion 9102';
const MARCADOR = 'ZZMARCADOREDICION';

const CLAVES_FLUJO = 'borradorId,casoId,createdAt,documentoIds,errorCodigo,estado,id,maxVueltas,pasoActual,tareaEstado,tipoEscrito,updatedAt,vuelta';
const CLAVES_RESUMEN = 'aprobadoEn,citasNoVerificadas,createdAt,editado,estado,flujoId,id,riesgo,tipoEscrito,version';
const CLAVES_VISTA = `${CLAVES_RESUMEN},advertencias,casoId,citas,contenido,evaluacionJuez,informeContraparte,texto,updatedAt,versiones`.split(',').sort().join(',');

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const claves = (o) => Object.keys(o || {}).sort().join(',');
const contieneReal = (texto) => {
  const t = String(texto).toLowerCase();
  return VALORES_REALES.filter((v) => t.includes(v));
};
const hayNombreReal = (texto) => {
  const t = String(texto).toLowerCase();
  return NOMBRES_REALES.some((n) => t.includes(n));
};

async function enviarConEscenario(metodo, endpoint, cuerpo, token, escenario) {
  const res = await fetch(BASE_API + endpoint, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(escenario ? { 'x-ia-escenario': escenario } : {}) },
    body: JSON.stringify(cuerpo),
  });
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }
  return { status: res.status, data, headers: res.headers };
}

async function esperarFlujo(casoId, flujoId, token, maxMs = 120000) {
  const limite = Date.now() + maxMs;
  let f = null;
  while (Date.now() < limite) {
    const r = await request('GET', `/casos/${casoId}/redaccion/${flujoId}`, null, token);
    f = r.data;
    if (f && f.estado !== 'en_curso') return f;
    await dormir(700);
  }
  return f;
}

/** Lee un ZIP: devuelve { partes: {nombre: Buffer}, orden: [nombres] } o null. Comprueba los tamaños. */
function leerZip(buf) {
  const fin = buf.length - 22;
  if (fin < 0 || buf.readUInt32LE(fin) !== 0x06054b50) return null;
  const n = buf.readUInt16LE(fin + 10);
  let pos = buf.readUInt32LE(fin + 16);
  const partes = {};
  const orden = [];
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) return null;
    const csz = buf.readUInt32LE(pos + 20);
    const usz = buf.readUInt32LE(pos + 24);
    const nl = buf.readUInt16LE(pos + 28);
    const off = buf.readUInt32LE(pos + 42);
    const nombre = buf.toString('utf8', pos + 46, pos + 46 + nl);
    const extra = buf.readUInt16LE(off + 28);
    const datos = zlib.inflateRawSync(buf.subarray(off + 30 + nl + extra, off + 30 + nl + extra + csz));
    if (datos.length !== usz) return null;
    partes[nombre] = datos;
    orden.push(nombre);
    pos += 46 + nl + buf.readUInt16LE(pos + 30) + buf.readUInt16LE(pos + 32);
  }
  return { partes, orden };
}

function leerZipSeguro(buf) {
  try {
    return leerZip(buf);
  } catch {
    return null;
  }
}

function archivosTs(dir) {
  const salida = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) salida.push(...archivosTs(ruta));
    else if (e.name.endsWith('.ts')) salida.push(ruta);
  }
  return salida;
}

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const casos = []; // ids de casos creados: se borran por la API al final
  const casosAuditados = [];
  try {
    const nuevoCaso = async (token, etiqueta) => {
      let r = await request('POST', '/clientes', { nombreCompleto: `ZZ-CHECK Cliente ${etiqueta}` }, token);
      if (r.status !== 201) throw new Error(`No se pudo crear el cliente ${etiqueta} (${r.status})`);
      creados.clientes.push(r.data.id);
      r = await request('POST', '/casos', { titulo: `ZZ-CHECK caso ${etiqueta}`, clienteId: r.data.id }, token);
      if (r.status !== 201) throw new Error(`No se pudo crear el caso ${etiqueta} (${r.status})`);
      casos.push(r.data.id);
      casosAuditados.push(r.data.id);
      return r.data.id;
    };
    /** Sube el documento ficticio, lo anonimiza (dos pasadas) y lo marca como revisado. */
    const subirRevisado = async (token, casoId, texto = TEXTO) => {
      const base = `/casos/${casoId}/documentos`;
      let r = await subirArchivo(base, { nombre: 'divorcio.txt', tipo: 'text/plain', contenido: Buffer.from(texto, 'utf8') }, {}, token);
      if (r.status !== 201) throw new Error(`No se pudo subir el documento (${r.status})`);
      const docId = r.data.id;
      const an = `${base}/${docId}/anonimizacion`;
      r = await request('POST', an, null, token);
      if (r.status === 503) {
        const error = new Error(`El servidor responde 503 («${r.data && r.data.message}»). Configura ANONIMIZACION_CLAVE y reinicia el backend.`);
        error.codigoSalida = 2;
        throw error;
      }
      r = await request('POST', an, null, token);
      r = await request('POST', `${an}/revisar`, { version: r.data.version }, token);
      if (r.status !== 200) throw new Error(`No se pudo revisar el documento (${r.status})`);
      return docId;
    };

    console.log('\n--- Preparación: caso, documento revisado y norma ficticia ---');
    const casoA = await nuevoCaso(a.token, 'A');
    const docA = await subirRevisado(a.token, casoA);
    ok(!!docA, 'A tiene un caso con un documento revisado');
    const normaId = sql(`INSERT INTO normas (nombre, numero, vigente, fuente_oficial, ficticia) VALUES (${lit(NORMA)}, '9102', true, 'https://example.invalid/zz-redaccion', true) RETURNING id`)?.[0]?.[0];
    ok(!!normaId, 'norma ficticia del corpus creada (necesita docker)');
    if (!normaId) return;
    const arts = [
      ['5', 'El divorcio y la asistencia familiar de los hijos se rigen por la zzredaccionprueba. Demanda de divorcio, asistencia familiar, hijos, matrimonio, zzredaccionprueba.', true],
      ['7', 'La asistencia familiar en el matrimonio y el divorcio sigue la zzredaccionprueba derogada. Demanda, hijos, asistencia familiar, zzredaccionprueba.', false],
      ['12', 'El demandado cumple la asistencia familiar de los hijos del matrimonio y del divorcio según la zzredaccionprueba, zzredaccionprueba.', true],
    ];
    for (const [num, texto, vigente] of arts) {
      sql(`INSERT INTO norma_articulos (norma_id, numero_articulo, epigrafe, texto, vigente) VALUES ('${normaId}', '${num}', 'Artículo de prueba ${num}', ${lit(texto)}, ${vigente})`);
    }

    console.log('\n--- Contrato y validación ---');
    const rutaRed = `/casos/${casoA}/redaccion`;
    const cuerpoOk = { tipoEscrito: 'demanda', documentoIds: [docA] };
    esperar(await request('POST', rutaRed, cuerpoOk, null), 401, 'sin token');
    esperar(await request('POST', rutaRed, { ...cuerpoOk, tipoEscrito: 'carta' }, a.token), 400, 'tipo de escrito inválido');
    esperar(await request('POST', rutaRed, { ...cuerpoOk, documentoIds: [] }, a.token), 400, 'sin documentos');
    esperar(await request('POST', rutaRed, { ...cuerpoOk, documentoIds: [docA, docA] }, a.token), 400, 'documentos repetidos');
    esperar(await request('POST', rutaRed, { ...cuerpoOk, extra: 1 }, a.token), 400, 'campo desconocido');
    esperar(await request('POST', rutaRed, { ...cuerpoOk, instrucciones: 'x'.repeat(2001) }, a.token), 400, 'instrucciones de más de 2000 caracteres');
    esperar(await request('POST', rutaRed, { ...cuerpoOk, documentoIds: [ID_FALSO] }, a.token), 404, 'documento inexistente');
    esperar(await request('POST', rutaRed, cuerpoOk, b.token), 404, 'B no crea un flujo en el caso de A');
    esperar(await request('GET', rutaRed, null, b.token), 404, 'B no lista los flujos de A');
    esperar(await request('GET', `/casos/${casoA}/borradores`, null, b.token), 404, 'B no lista los borradores de A');
    esperar(await request('GET', `/casos/${ID_FALSO}/redaccion`, null, a.token), 404, 'caso inexistente');
    esperar(await request('GET', `${rutaRed}/${ID_FALSO}`, null, a.token), 404, 'flujo inexistente');
    esperar(await request('POST', `/casos/${casoA}/ia/tareas`, { agente: 'redactor', documentoIds: [docA] }, a.token), 400, 'el agente redactor no se lanza por /ia/tareas');
    esperar(await request('POST', `/casos/${casoA}/ia/tareas`, { agente: 'juez', documentoIds: [docA] }, a.token), 400, 'el agente juez no se lanza por /ia/tareas');
    let r = await request('GET', rutaRed, null, a.token);
    ok(r.status === 200 && Array.isArray(r.data) && r.data.length === 0, 'sin flujos, la lista está vacía');
    r = await request('GET', `/casos/${casoA}/borradores`, null, a.token);
    ok(r.status === 200 && Array.isArray(r.data) && r.data.length === 0, 'sin borradores, la lista está vacía');

    console.log('\n--- Una admisión no admite redacción ---');
    r = await request('POST', '/admisiones', {}, a.token);
    if (r.status === 201) {
      const adm = r.data.id;
      casosAuditados.push(adm);
      esperar(await request('GET', `/casos/${adm}/redaccion`, null, a.token), 404, 'GET /redaccion de una admisión da 404');
      esperar(await request('POST', `/casos/${adm}/redaccion`, { tipoEscrito: 'demanda', documentoIds: [ID_FALSO] }, a.token), 404, 'POST /redaccion de una admisión da 404');
      esperar(await request('GET', `/casos/${adm}/borradores`, null, a.token), 404, 'GET /borradores de una admisión da 404');
      await request('DELETE', `/admisiones/${adm}`, null, a.token);
    } else {
      ok(false, `no se pudo crear la admisión (${r.status})`);
    }

    console.log('\n--- Guardia: documento sin revisar ---');
    const subida = await subirArchivo(`/casos/${casoA}/documentos`, { nombre: 'sin-revisar.txt', tipo: 'text/plain', contenido: Buffer.from('Texto breve sin anonimizar.\n') }, {}, a.token);
    esperar(subida, 201, 'A sube un documento sin anonimizar');
    // Desde la Fase 9 un documento limpio se revisa solo al subirlo: se devuelve a borrador para probar la guardia.
    sql(`UPDATE anonimizaciones SET estado = 'borrador', revision_automatica = false, revisado_por_usuario_id = NULL, revisado_en = NULL WHERE documento_id = '${subida.data.id}'`);
    r = await request('POST', rutaRed, { tipoEscrito: 'memorial', documentoIds: [subida.data.id] }, a.token);
    ok(r.status === 422 && r.data && r.data.codigo === 'documento_no_revisado', 'documento sin revisar: 422 documento_no_revisado');

    console.log('\n--- Instrucciones: anonimización y riesgo residual ---');
    const flujosAntes = sql(`SELECT count(*) FROM ia_flujos WHERE caso_id = '${casoA}'`)?.[0]?.[0];
    const rutaPrev = `${rutaRed}/instrucciones/previsualizar`;
    const malas = 'Enfatizar a Pedro Gonzales Flores, con C.I. 1234567.';
    const prevMala = await request('POST', rutaPrev, { instrucciones: malas }, a.token);
    esperar(prevMala, 200, 'vista previa de instrucciones con datos nuevos');
    ok(!!prevMala.data && Array.isArray(prevMala.data.riesgos) && prevMala.data.riesgos.length > 0 && prevMala.data.riesgos.every((x) => x.inicio >= 0 && x.fin <= prevMala.data.textoAnonimo.length && x.inicio < x.fin), 'la vista previa lista los riesgos con posiciones sobre textoAnonimo');
    r = await request('POST', rutaRed, { ...cuerpoOk, instrucciones: malas, instruccionesHuella: prevMala.data && prevMala.data.huella }, a.token);
    ok(r.status === 422 && r.data && r.data.codigo === 'riesgo_residual' && r.data.campo === 'instrucciones' && Array.isArray(r.data.riesgos) && r.data.riesgos.length > 0, 'instrucciones con datos que no están en el caso: 422 riesgo_residual con posiciones');
    ok(!!r.data && !JSON.stringify(r.data).toLowerCase().includes('gonzales') && !JSON.stringify(r.data).includes('1234567'), 'el 422 no repite el texto de las instrucciones');
    ok(sql(`SELECT count(*) FROM ia_flujos WHERE caso_id = '${casoA}'`)?.[0]?.[0] === flujosAntes, 'el 422 no creó ningún flujo');

    console.log('\n--- Flujo completo con 2 vueltas ---');
    const instrucciones = 'Enfatizar el interés superior de los hijos y la situación de Marcelina Quispe Mamani.';
    esperar(await request('POST', rutaPrev, { instrucciones }, null), 401, 'vista previa sin token');
    esperar(await request('POST', rutaPrev, { instrucciones }, b.token), 404, 'B no previsualiza instrucciones en el caso de A');
    esperar(await request('POST', rutaPrev, { instrucciones: '' }, a.token), 400, 'vista previa sin texto');
    esperar(await request('POST', rutaPrev, { instrucciones: 'x'.repeat(2001) }, a.token), 400, 'vista previa con más de 2000 caracteres');
    esperar(await request('POST', rutaPrev, { instrucciones, otro: 1 }, a.token), 400, 'vista previa con campo desconocido');
    const prev = await request('POST', rutaPrev, { instrucciones }, a.token);
    esperar(prev, 200, 'A previsualiza las instrucciones anonimizadas');
    ok(!!prev.data && claves(prev.data) === 'huella,riesgos,textoAnonimo', `forma de la vista previa (${claves(prev.data)})`);
    ok(!!prev.data && /\[PERSONA_\d+\]/.test(prev.data.textoAnonimo) && contieneReal(prev.data.textoAnonimo).length === 0 && prev.data.riesgos.length === 0, 'textoAnonimo trae el seudónimo y ningún dato real; sin riesgos');
    ok(!!prev.data && /^[0-9a-f]{64}$/.test(prev.data.huella), 'huella: HMAC-SHA256 en hexadecimal');
    const prev2 = await request('POST', rutaPrev, { instrucciones }, a.token);
    ok(!!prev2.data && !!prev.data && prev2.data.huella === prev.data.huella, 'la huella es estable para el mismo texto anónimo');
    const prevOtra = await request('POST', rutaPrev, { instrucciones: 'Enfatizar la urgencia del caso.' }, a.token);
    ok(!!prevOtra.data && !!prev.data && prevOtra.data.huella !== prev.data.huella, 'otro texto da otra huella');
    esperar(await request('POST', rutaPrev, { instrucciones }, admin), 200, 'el admin también previsualiza');
    const flujosPrevios = sql(`SELECT count(*) FROM ia_flujos WHERE caso_id = '${casoA}'`)?.[0]?.[0];
    esperar(await request('POST', rutaRed, { ...cuerpoOk, instrucciones }, a.token), 400, 'instrucciones sin instruccionesHuella: 400');
    esperar(await request('POST', rutaRed, { ...cuerpoOk, instrucciones, instruccionesHuella: 'abc' }, a.token), 400, 'instruccionesHuella con mala forma: 400');
    r = await request('POST', rutaRed, { ...cuerpoOk, instrucciones, instruccionesHuella: '0'.repeat(64) }, a.token);
    ok(r.status === 409 && !!r.data && r.data.codigo === 'instrucciones_cambiaron' && claves(r.data) === 'codigo,error,message,statusCode', `huella que no coincide: 409 instrucciones_cambiaron (${r.status} ${claves(r.data)})`);
    r = await request('POST', rutaRed, { ...cuerpoOk, instrucciones, instruccionesHuella: prevOtra.data && prevOtra.data.huella }, a.token);
    ok(r.status === 409 && !!r.data && r.data.codigo === 'instrucciones_cambiaron', 'la huella de otro texto tampoco vale');
    ok(sql(`SELECT count(*) FROM ia_flujos WHERE caso_id = '${casoA}'`)?.[0]?.[0] === flujosPrevios, 'los 400 y 409 no crearon flujos');
    const grande = await fetch(`${BASE_API}${rutaRed}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.token}` }, body: JSON.stringify({ ...cuerpoOk, instrucciones: 'x'.repeat(600000) }) });
    ok(grande.status === 413, `un cuerpo JSON de más de 512 kb da 413 (obtenido ${grande.status})`);
    r = await request('POST', rutaRed, { ...cuerpoOk, instrucciones, instruccionesHuella: prev.data && prev.data.huella }, a.token);
    esperar(r, 202, 'A crea el flujo de redacción');
    const flujoId = r.data && r.data.id;
    if (!flujoId) return;
    ok(claves(r.data) === CLAVES_FLUJO, `forma del flujo creado (${claves(r.data)})`);
    ok(r.data.estado === 'en_curso' && r.data.vuelta === 0 && r.data.pasoActual === 'redactor' && r.data.maxVueltas === 2 && r.data.tipoEscrito === 'demanda', 'estado inicial: en_curso, vuelta 0, paso redactor');
    const anon = sql(`SELECT instrucciones_anonimas FROM ia_flujos WHERE id = '${flujoId}'`)?.[0]?.[0] || '';
    ok(/\[PERSONA_\d+\]/.test(anon) && contieneReal(anon).length === 0, 'las instrucciones se guardan anonimizadas (con seudónimo, sin el nombre)');
    esperar(await request('POST', rutaRed, cuerpoOk, a.token), 429, 'segundo flujo en el mismo caso mientras hay uno en curso');
    esperar(await request('GET', `${rutaRed}/${flujoId}`, null, b.token), 404, 'B no ve el flujo de A');
    const final = await esperarFlujo(casoA, flujoId, a.token);
    ok(!!final && final.estado === 'completado', `el flujo termina completado (${final && final.estado} ${final && final.errorCodigo})`);
    if (!final || final.estado !== 'completado') return;
    ok(final.vuelta === 1 && final.pasoActual === 'juez' && !!final.borradorId, 'terminó en la vuelta 1 (el juez corrige en la 0 y no en la 1) y tiene borrador');
    ok(claves(final) === `${CLAVES_FLUJO},borradores`.split(',').sort().join(','), `detalle del flujo con borradores (${claves(final)})`);
    ok(Array.isArray(final.borradores) && final.borradores.length === 2 && final.borradores[0].version === 1 && final.borradores[1].version === 2, 'dos versiones del borrador (una por vuelta)');
    ok(final.borradores.length === 2 && final.borradores[0].riesgo === 'medio' && final.borradores[1].riesgo === 'bajo', 'riesgo del juez: medio en la vuelta 0 y bajo en la 1');

    const tareas = sql(`SELECT agente, flujo_vuelta, estado FROM ia_tareas WHERE flujo_id = '${flujoId}' ORDER BY created_at`);
    ok(!!tareas && tareas.map((t) => `${t[0]}:${t[1]}:${t[2]}`).join(',') === 'redactor:0:completada,contraparte:0:completada,juez:0:completada,redactor:1:completada,contraparte:1:completada,juez:1:completada', `seis tareas en orden, todas completadas (${tareas && tareas.map((t) => t[0] + t[1]).join(',')})`);
    const auditoriaTareas = sql(`SELECT count(*) FROM ia_auditoria WHERE caso_id = '${casoA}' AND resultado = 'ok' AND agente IN ('redactor','contraparte','juez') AND tarea_id IN (SELECT id FROM ia_tareas WHERE flujo_id = '${flujoId}')`);
    ok(!!auditoriaTareas && auditoriaTareas[0][0] === '6', 'las seis tareas pasaron por la cola y quedaron en la auditoría');
    const huellas = sql(`SELECT count(*) FROM ia_auditoria WHERE caso_id = '${casoA}' AND agente IN ('redactor','contraparte','juez') AND huella_prompt IS NOT NULL AND prompt_version IN ('v1','v2','v3','v4','v5') AND tokens_entrada > 0`);
    ok(!!huellas && huellas[0][0] === '6', 'cada tarea registró su huella, su versión de prompt y sus tokens');
    ok(sql(`SELECT count(*) FROM (SELECT 1 FROM ia_tareas WHERE flujo_id = '${flujoId}' GROUP BY agente, flujo_vuelta HAVING count(*) > 1) x`)?.[0]?.[0] === '0', 'ningún paso se encoló dos veces');
    const duplicada = sql(`INSERT INTO ia_tareas (caso_id, agente, documento_ids, estado, prompt_version, flujo_id, flujo_vuelta) VALUES ('${casoA}', 'juez', '[]', 'fallida', 'v1', '${flujoId}', 0) RETURNING id`);
    ok(duplicada === null, 'el índice único impide encolar dos veces el mismo paso');

    console.log('\n--- /ia/tareas no entrega el resultado de estos agentes ---');
    r = await request('GET', `/casos/${casoA}/ia/tareas`, null, a.token);
    const delFlujo = Array.isArray(r.data) ? r.data.filter((t) => ['redactor', 'contraparte', 'juez'].includes(t.agente)) : [];
    ok(r.status === 200 && delFlujo.length === 6 && delFlujo.every((t) => t.resultado === null && t.estado === 'completada'), 'las seis tareas salen con resultado null por /ia/tareas');
    ok(!JSON.stringify(r.data).toLowerCase().includes('marcelina'), '/ia/tareas no trae datos reales');
    ok(sql(`SELECT count(*) FROM ia_auditoria WHERE caso_id = '${casoA}' AND resultado = 'ver_resultado_ia' AND agente IN ('redactor','contraparte','juez')`)?.[0]?.[0] === '0', 'ver /ia/tareas no registra ver_resultado_ia de estos agentes');

    console.log('\n--- Nada real en la base; datos reales solo en el GET del dueño ---');
    const filas = [
      ['ia_tareas', sql(`SELECT row_to_json(t)::text FROM ia_tareas t WHERE caso_id = '${casoA}'`)],
      ['ia_flujos', sql(`SELECT row_to_json(f)::text FROM ia_flujos f WHERE caso_id = '${casoA}'`)],
      ['ia_borradores (partes de la IA)', sql(`SELECT contenido_anonimo::text || informe_contraparte::text || evaluacion_juez::text || citas::text FROM ia_borradores WHERE caso_id = '${casoA}'`)],
      ['ia_auditoria', sql(`SELECT row_to_json(x)::text FROM ia_auditoria x WHERE caso_id = '${casoA}'`)],
    ];
    for (const [nombre, f] of filas) {
      if (f === null) ok(false, `no se pudo leer ${nombre}`);
      else ok(f.length > 0 && contieneReal(f.join(' ')).length === 0, `${nombre}: sin datos reales (${contieneReal(f.join(' ')).join(', ')})`);
    }
    const borradorV1 = final.borradores[0].id;
    const borradorV2 = final.borradores[1].id;
    r = await request('GET', `/casos/${casoA}/borradores`, null, a.token);
    esperar(r, 200, 'A lista los borradores');
    ok(Array.isArray(r.data) && r.data.length === 2 && claves(r.data[0]) === CLAVES_RESUMEN.split(',').sort().join(','), `forma del resumen de borrador (${claves(r.data && r.data[0])})`);
    ok(Array.isArray(r.data) && r.data[0].version === 2 && r.data[1].version === 1, 'la lista va de la versión más reciente a la más antigua');
    r = await request('GET', `/casos/${casoA}/borradores/${borradorV1}`, null, a.token);
    esperar(r, 200, 'A abre la versión 1 del borrador');
    const v1 = r.data;
    ok(!!v1 && claves(v1) === CLAVES_VISTA, `forma completa del borrador (${claves(v1)})`);
    ok(!!v1 && v1.version === 1 && v1.estado === 'borrador' && v1.editado === false && v1.tipoEscrito === 'demanda' && v1.riesgo === 'medio', 'versión 1: borrador sin editar, riesgo medio');
    const textoEsperado = v1 ? `# ${v1.contenido.titulo}\n\n${v1.contenido.secciones.map((s) => `## ${s.titulo}\n${s.contenido}`).join('\n\n')}\n\n## Petitorio\n${v1.contenido.petitorio.map((p) => `- ${p}`).join('\n')}` : '';
    ok(!!v1 && hayNombreReal(JSON.stringify(v1.contenido)) && v1.texto === textoEsperado, 'el borrador llega rehidratado y su texto editable sigue el formato # / ##');
    ok(!!v1 && hayNombreReal(JSON.stringify(v1.informeContraparte)), 'el informe de la contraparte llega rehidratado');
    ok(!!v1 && !!v1.evaluacionJuez && v1.evaluacionJuez.correccionesObligatorias.length > 0 && v1.evaluacionJuez.riesgo === 'medio' && claves(v1.evaluacionJuez.puntuaciones) === 'claridad,coherencia,fundamentoNormativo,interesSuperior,prueba,requisitosFormales', 'la evaluación del juez trae puntuaciones, correcciones y riesgo (vuelta 0)');
    ok(!!v1 && v1.versiones.length === 2 && v1.versiones[0].version === 1 && claves(v1.versiones[0]) === 'createdAt,editado,estado,id,riesgo,version', 'historial de versiones en el detalle');
    r = await request('GET', `/casos/${casoA}/borradores/${borradorV2}`, null, a.token);
    const v2 = r.data;
    ok(!!v2 && v2.evaluacionJuez.correccionesObligatorias.length === 0 && v2.evaluacionJuez.riesgo === 'bajo' && v2.contenido.secciones.some((s) => s.titulo === 'Correcciones atendidas'), 'versión 2: el Redactor corrigió y el juez ya no exige correcciones');
    esperar(await request('GET', `/casos/${casoA}/borradores/${borradorV1}`, null, b.token), 404, 'B no abre el borrador de A');
    esperar(await request('GET', `/casos/${casoA}/borradores/${ID_FALSO}`, null, a.token), 404, 'borrador inexistente');
    r = await request('GET', `/casos/${casoA}/borradores/${borradorV1}`, null, admin);
    ok(r.status === 200 && hayNombreReal(JSON.stringify(r.data.contenido)), 'el admin ve el borrador rehidratado');
    const resp = await fetch(`${BASE_API}/casos/${casoA}/borradores/${borradorV1}`, { headers: { Authorization: `Bearer ${a.token}` } });
    ok((resp.headers.get('cache-control') || '').includes('no-store'), 'GET /borradores/:id lleva Cache-Control: no-store');
    const respFlujo = await fetch(`${BASE_API}${rutaRed}`, { headers: { Authorization: `Bearer ${a.token}` } });
    ok((respFlujo.headers.get('cache-control') || '').includes('no-store'), 'GET /redaccion lleva Cache-Control: no-store');

    console.log('\n--- Verificador de citas ---');
    const citas = v2 ? v2.citas : [];
    ok(!!v2 && claves(citas[0]) === 'articulo,cita,estado,fuente,motivo,norma', `forma de una cita verificada (${claves(citas[0])})`);
    const cita999 = citas.find((c) => c.cita === 'Art. 999 de la Ley 603');
    ok(!!cita999 && cita999.estado === 'no_verificada' && !!cita999.motivo, 'la cita inventada «Art. 999 de la Ley 603» queda no_verificada');
    ok(citas.filter((c) => c.cita === 'Art. 999 de la Ley 603').length === 1, 'la cita repetida (estructura y texto) se cuenta una vez');
    const cita5 = citas.find((c) => c.cita === `Art. 5 de la ${NORMA}`);
    ok(!!cita5 && cita5.estado === 'verificada' && cita5.norma === NORMA && cita5.motivo === null, 'un artículo vigente del corpus queda verificada');
    const cita7 = citas.find((c) => c.cita === `Art. 7 de la ${NORMA}`);
    ok(!!cita7 && cita7.estado === 'derogada', 'un artículo del corpus que no está vigente queda derogada');
    ok(!!v2 && v2.citasNoVerificadas === citas.filter((c) => c.estado !== 'verificada').length && v2.citasNoVerificadas >= 2, 'el resumen cuenta las citas no verificadas y derogadas');
    ok(!!v2 && v2.advertencias.length > 0 && v2.advertencias.every((m) => typeof m === 'string'), 'el borrador avisa de las citas sin verificar');

    console.log('\n--- Versiones, edición y aprobación ---');
    const textoEditado = `# Escrito de Marcelina Quispe Mamani\n\n## Hechos\n${MARCADOR} Nos casamos el 15 de mayo de 2012; ver Art. 999 de la Ley 603.\n\n## Petitorio\n- Se admita.`;
    esperar(await request('PUT', `/casos/${casoA}/borradores/${borradorV2}`, {}, a.token), 400, 'PUT sin contenidoEditado');
    esperar(await request('PUT', `/casos/${casoA}/borradores/${borradorV2}`, { contenidoEditado: '' }, a.token), 400, 'PUT con texto vacío');
    esperar(await request('PUT', `/casos/${casoA}/borradores/${borradorV2}`, { contenidoEditado: 'x'.repeat(100001) }, a.token), 400, 'PUT con más de 100000 caracteres');
    esperar(await request('PUT', `/casos/${casoA}/borradores/${borradorV2}`, { contenidoEditado: 'x', otro: 1 }, a.token), 400, 'PUT con campo desconocido');
    esperar(await request('PUT', `/casos/${casoA}/borradores/${borradorV2}`, { contenidoEditado: textoEditado }, b.token), 404, 'B no edita el borrador de A');
    r = await request('PUT', `/casos/${casoA}/borradores/${borradorV2}`, { contenidoEditado: textoEditado }, a.token);
    esperar(r, 200, 'A edita la versión 2');
    const v3 = r.data;
    ok(!!v3 && claves(v3) === CLAVES_VISTA && v3.version === 3 && v3.id !== borradorV2 && v3.estado === 'borrador' && v3.editado === true && v3.texto === textoEditado, 'la edición crea la versión 3 con el texto del abogado');
    if (!v3) return;
    ok(v3.citas.some((c) => c.cita === 'Art. 999 de la Ley 603' && c.estado === 'no_verificada'), 'las citas se verifican sobre el texto editado');
    ok(v3.versiones.length === 3 && !!v3.evaluacionJuez && v3.evaluacionJuez.riesgo === 'bajo', 'la versión editada conserva el informe y la evaluación y entra al historial');
    r = await request('GET', `/casos/${casoA}/borradores/${borradorV2}`, null, a.token);
    ok(r.status === 200 && r.data.editado === false && r.data.texto !== textoEditado, 'la versión editada no cambia');
    r = await request('GET', `/casos/${casoA}/borradores`, null, a.token);
    ok(Array.isArray(r.data) && r.data.length === 3 && r.data[0].version === 3 && r.data[0].editado === true, 'la lista ya trae tres versiones');
    // El texto tiene saltos de línea: se compara en SQL (psql devolvería una fila por línea).
    const enBd = sql(`SELECT contenido_editado LIKE '%${MARCADOR}%' AND lower(contenido_editado) LIKE '%marcelina%' FROM ia_borradores WHERE id = '${v3.id}'`);
    ok(!!enBd && enBd[0][0] === 't', 'contenido_editado guarda el texto real del abogado en el servidor');
    const sinEdicion = sql(`SELECT contenido_anonimo::text || informe_contraparte::text || evaluacion_juez::text || citas::text FROM ia_borradores WHERE caso_id = '${casoA}'`);
    ok(!!sinEdicion && contieneReal(sinEdicion.join(' ')).length === 0 && !sinEdicion.join(' ').includes(MARCADOR), 'las partes de la IA siguen anonimizadas tras editar');

    // Aprobar: con citas no verificadas hace falta confirmarlo.
    esperar(await request('POST', `/casos/${casoA}/borradores/${v3.id}/aprobar`, {}, b.token), 404, 'B no aprueba el borrador de A');
    r = await request('POST', `/casos/${casoA}/borradores/${v3.id}/aprobar`, {}, a.token);
    ok(r.status === 409 && !!r.data && r.data.codigo === 'citas_no_verificadas' && r.data.cantidad >= 1, 'aprobar con citas no verificadas: 409 citas_no_verificadas');
    esperar(await request('POST', `/casos/${casoA}/borradores/${v3.id}/aprobar`, { aceptarCitasNoVerificadas: 'si' }, a.token), 400, 'aceptarCitasNoVerificadas debe ser booleano');
    r = await request('POST', `/casos/${casoA}/borradores/${v3.id}/aprobar`, { aceptarCitasNoVerificadas: true }, a.token);
    esperar(r, 200, 'aprobar aceptando las citas no verificadas');
    ok(!!r.data && r.data.estado === 'aprobado' && !!r.data.aprobadoEn, 'queda aprobado con fecha');
    ok(sql(`SELECT aprobado_por = '${a.usuarioId}' FROM ia_borradores WHERE id = '${v3.id}'`)?.[0]?.[0] === 't', 'aprobado_por guarda al usuario');
    esperar(await request('PUT', `/casos/${casoA}/borradores/${v3.id}`, { contenidoEditado: 'otro' }, a.token), 409, 'una versión aprobada no se edita');
    esperar(await request('POST', `/casos/${casoA}/borradores/${v3.id}/aprobar`, {}, a.token), 409, 'ni se aprueba dos veces');
    esperar(await request('POST', `/casos/${casoA}/borradores/${v3.id}/descartar`, null, a.token), 409, 'ni se descarta');
    ok(sql(`SELECT count(*) FROM ia_borradores WHERE flujo_id = '${flujoId}'`)?.[0]?.[0] === '3', 'los intentos sobre la aprobada no crearon versiones');

    // Una edición sin citas se aprueba sin confirmar nada.
    const textoLimpio = '# Título de prueba\n\n## Hechos\nTexto limpio & <seguro> sin citas.\u0001\n\n## Petitorio\n- Se admita.';
    r = await request('PUT', `/casos/${casoA}/borradores/${borradorV1}`, { contenidoEditado: textoLimpio }, a.token);
    esperar(r, 200, 'A edita la versión 1 (no la última)');
    const v4 = r.data;
    if (!v4) return;
    ok(v4.version === 4 && v4.citasNoVerificadas === 0 && v4.citas.length === 0, 'la versión 4 no tiene citas');
    r = await request('POST', `/casos/${casoA}/borradores/${v4.id}/aprobar`, {}, a.token);
    ok(r.status === 409 && !!r.data && r.data.codigo === 'ya_hay_aprobada', 'una sola versión aprobada por flujo: 409 ya_hay_aprobada');
    r = await request('GET', `/casos/${casoA}/borradores/${v4.id}`, null, a.token);
    ok(r.status === 200 && r.data.estado === 'borrador', 'la versión que no se pudo aprobar sigue como borrador');
    ok(sql("SELECT 1 FROM pg_indexes WHERE indexname = 'ux_ia_borradores_aprobado_flujo'")?.length === 1, 'existe el índice único parcial de una aprobada por flujo');
    ok(sql(`UPDATE ia_borradores SET estado = 'aprobado' WHERE id = '${v4.id}'`) === null, 'la base también impide dos aprobadas por flujo');

    // Descartar.
    r = await request('PUT', `/casos/${casoA}/borradores/${borradorV1}`, { contenidoEditado: 'Texto para descartar.' }, a.token);
    const v5 = r.data;
    if (!v5) return;
    r = await request('POST', `/casos/${casoA}/borradores/${v5.id}/descartar`, null, a.token);
    ok(r.status === 200 && r.data.estado === 'descartado', 'A descarta la versión 5');
    esperar(await request('PUT', `/casos/${casoA}/borradores/${v5.id}`, { contenidoEditado: 'otro' }, a.token), 409, 'un borrador descartado no se edita');
    esperar(await request('POST', `/casos/${casoA}/borradores/${v5.id}/aprobar`, { aceptarCitasNoVerificadas: true }, a.token), 409, 'ni se aprueba');
    esperar(await request('POST', `/casos/${casoA}/borradores/${v5.id}/descartar`, null, a.token), 409, 'ni se descarta otra vez');
    esperar(await request('POST', `/casos/${casoA}/borradores/${v5.id}/descartar`, null, b.token), 404, 'B no descarta lo de A');

    console.log('\n--- Exportar a Word (DOCX) ---');
    esperar(await descargar(`/casos/${casoA}/borradores/${v4.id}/docx`, null), 401, 'sin token');
    esperar(await descargar(`/casos/${casoA}/borradores/${v4.id}/docx`, b.token), 404, 'B no descarga el Word de A');
    let d = await descargar(`/casos/${casoA}/borradores/${v4.id}/docx`, a.token);
    esperar(d, 200, 'A descarga el Word de la versión 4');
    const disposicion = d.headers.get('content-disposition') || '';
    ok(disposicion.startsWith('attachment') && disposicion.includes('.docx'), 'Content-Disposition: attachment con .docx');
    ok((d.headers.get('cache-control') || '').includes('no-store'), 'Cache-Control: no-store');
    ok((d.headers.get('content-type') || '').includes('wordprocessingml.document'), 'tipo MIME de Word');
    ok(d.buffer.subarray(0, 2).toString() === 'PK', 'el archivo empieza por PK');
    let zip = leerZipSeguro(d.buffer);
    ok(!!zip && zip.orden.join(',') === '[Content_Types].xml,_rels/.rels,word/document.xml', 'el ZIP trae las tres partes mínimas y sus tamaños coinciden');
    let xml = zip ? zip.partes['word/document.xml'].toString('utf8') : '';
    ok(xml.includes('Título de prueba') && xml.includes('<w:b/>'), 'word/document.xml contiene el título (en negrita)');
    ok(xml.includes('Texto limpio &amp; &lt;seguro&gt; sin citas.') && !xml.includes('\u0001'), 'el texto va escapado y sin caracteres de control');
    ok((xml.match(/<w:p[ >/]/g) || []).length >= 6, 'un párrafo por línea');
    try {
      const { validarDocxZip } = require('../dist/modules/documentos/validar-zip');
      ok(validarDocxZip(d.buffer) === null, 'validarDocxZip (el de las subidas) acepta el archivo');
    } catch {
      console.log('⚠️  Sin dist/: no se ejecutó validarDocxZip (haz npm run build).');
    }
    d = await descargar(`/casos/${casoA}/borradores/${borradorV2}/docx`, a.token);
    zip = leerZipSeguro(d.buffer);
    xml = zip ? zip.partes['word/document.xml'].toString('utf8') : '';
    ok(d.status === 200 && xml.includes('Borrador de demanda') && hayNombreReal(xml), 'sin edición, el Word usa el texto del Redactor rehidratado (con su título)');

    // Formato forense (Fase 9): suma, destinatario, NUREJ, por tanto, otrosíes y firma; márgenes y estilos propios.
    esperar(await descargar(`/casos/${casoA}/borradores/${v4.id}/docx?formato=otro`, a.token), 400, 'formato inválido -> 400');
    d = await descargar(`/casos/${casoA}/borradores/${v4.id}/docx?formato=simple`, a.token);
    ok(d.status === 200 && !!leerZipSeguro(d.buffer) && leerZipSeguro(d.buffer).orden.join(',') === '[Content_Types].xml,_rels/.rels,word/document.xml', 'formato=simple es la salida de siempre');
    d = await descargar(`/casos/${casoA}/borradores/${v4.id}/docx?formato=forense`, a.token);
    esperar(d, 200, 'A descarga el Word forense');
    zip = leerZipSeguro(d.buffer);
    ok(!!zip && !!zip.partes['word/styles.xml'] && !!zip.partes['word/_rels/document.xml.rels'], 'el Word forense trae estilos y relaciones');
    xml = zip ? zip.partes['word/document.xml'].toString('utf8') : '';
    ok(/<w:pgMar [^>]*w:left="1701"/.test(xml) && xml.includes('w:w="12240"'), 'margen izquierdo de 3 cm y papel carta');
    ok(xml.includes('SEÑOR JUEZ PÚBLICO DE FAMILIA') && xml.includes('POR TANTO:') && xml.includes('Matrícula: ________'), 'trae destinatario, «POR TANTO:» y la firma con matrícula');
    ok(xml.includes('SOLICITA'), 'la suma empieza con «SOLICITA»');
    ok(!!zip && zip.partes['word/styles.xml'].toString('utf8').includes('Times New Roman'), 'fuente Times New Roman en los estilos');
    try {
      const { validarDocxZip } = require('../dist/modules/documentos/validar-zip');
      ok(validarDocxZip(d.buffer) === null, 'validarDocxZip acepta el Word forense');
    } catch {
      console.log('⚠️  Sin dist/: no se ejecutó validarDocxZip sobre el Word forense.');
    }

    console.log('\n--- Escritos internos: dictamen y requisitos ---');
    for (const t of ['dictamen', 'informe_cliente', 'conciliacion', 'estrategia_probatoria']) {
      r = await request('GET', `/agente/casos/${casoA}/requisitos?tipoEscrito=${t}`, null, a.token);
      ok(r.status === 200 && r.data.tipoEscrito === t, `requisitos acepta el tipo ${t} (${r.status})`);
    }
    esperar(await request('GET', `/agente/casos/${casoA}/requisitos?tipoEscrito=inventado`, null, a.token), 400, 'requisitos rechaza un tipo desconocido');
    r = await request('POST', rutaRed, { tipoEscrito: 'dictamen', documentoIds: [docA] }, a.token);
    esperar(r, 202, 'se crea un flujo de dictamen');
    if (r.data && r.data.id) {
      const fd = await esperarFlujo(casoA, r.data.id, a.token);
      ok(!!fd && fd.estado === 'completado' && !!fd.borradorId, 'el flujo de dictamen termina con borrador');
      d = fd && fd.borradorId ? await descargar(`/casos/${casoA}/borradores/${fd.borradorId}/docx?formato=forense`, a.token) : { status: 0 };
      const zd = d.status === 200 ? leerZipSeguro(d.buffer) : null;
      const xd = zd ? zd.partes['word/document.xml'].toString('utf8') : '';
      ok(!!zd && !xd.includes('SEÑOR JUEZ') && !xd.includes('POR TANTO:') && !xd.includes('NUREJ'), 'el dictamen sale como documento interno (sin encabezado judicial ni POR TANTO)');
    }

    sql(`UPDATE ia_borradores SET contenido_editado = repeat('a', 300001) WHERE id = '${v5.id}'`);
    d = await descargar(`/casos/${casoA}/borradores/${v5.id}/docx`, a.token);
    ok(d.status === 413 && d.buffer.toString('utf8').includes('texto_demasiado_largo'), `un texto que supera el máximo no se trunca: 413 texto_demasiado_largo (obtenido ${d.status})`);

    console.log('\n--- Citas del texto compuesto (dist) ---');
    try {
      const { sinCitasEnTexto, extraerCitasDeTexto } = require('../dist/modules/normas/citas-en-texto');
      ok(sinCitasEnTexto('Art. 5 de la Ley 603 y Art. 9 de la Ley 700', (c) => c.norma === 'Ley 603') === 'cita y Art. 9 de la Ley 700', 'solo se quitan las citas cuya norma está en el corpus');
      ok(extraerCitasDeTexto('Art. 12 del Código de las Familias; Art. 3 del Código Penal; Art. 4 del Código Procesal Civil').length === 3, 'los códigos de la lista cerrada se reconocen');
      ok(extraerCitasDeTexto('Art. 12 del Código Marcelina Quispe; Art. 3 del Código Inventado').length === 0, 'un «Código» fuera de la lista no se reconoce (no esconde nombres)');
    } catch {
      console.log('⚠️  Sin dist/: no se probaron las citas del texto compuesto.');
    }

    console.log('\n--- Auditoría de la redacción ---');
    const aud = sql(`SELECT resultado, referencia_id IS NOT NULL, usuario_id FROM ia_auditoria WHERE caso_id = '${casoA}' AND resultado IN ('crear_flujo','ver_borrador','editar_borrador','aprobar_borrador','descartar_borrador','descargar_docx')`);
    for (const accion of ['crear_flujo', 'ver_borrador', 'editar_borrador', 'aprobar_borrador', 'descartar_borrador', 'descargar_docx']) {
      ok(!!aud && aud.some((f) => f[0] === accion && f[1] === 't' && (f[2] === a.usuarioId || accion === 'ver_borrador')), `auditoría: ${accion} (con referencia y usuario)`);
    }
    const audTodo = sql(`SELECT row_to_json(x)::text FROM ia_auditoria x WHERE caso_id = '${casoA}'`);
    ok(!!audTodo && contieneReal(audTodo.join(' ')).length === 0 && !audTodo.join(' ').includes(MARCADOR), 'ia_auditoria no guarda contenido ni datos reales');

    console.log('\n--- contenido_editado nunca llega a la IA ---');
    const permitidos = ['entities/ia-borrador.entity.ts', 'modules/redaccion/borradores.service.ts', 'modules/redaccion/dto/redaccion.dto.ts', 'modules/revisiones/revisiones.service.ts'];
    const raiz = path.resolve(__dirname, '..', 'src');
    const menciones = archivosTs(raiz)
      .filter((f) => /contenido_?editado/i.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(raiz, f).split(path.sep).join('/'));
    ok(menciones.length > 0 && menciones.every((m) => permitidos.includes(m)), `solo la entidad, el DTO y BorradoresService mencionan el texto editado (${menciones.join(', ')})`);
    ok(!menciones.some((m) => m.startsWith('modules/ia/')), 'ninguna ruta de IA (modules/ia) lo menciona');
    ok(/NUNCA/.test(fs.readFileSync(path.join(raiz, 'entities', 'ia-borrador.entity.ts'), 'utf8')), 'la entidad documenta que nunca va a la IA');
    const carpetaPrompts = path.resolve(__dirname, '..', 'prompts');
    const prompts = fs.readdirSync(carpetaPrompts).map((f) => fs.readFileSync(path.join(carpetaPrompts, f), 'utf8')).join('\n');
    ok(!/contenido_?editado/i.test(prompts), 'los prompts no lo mencionan');

    console.log('\n--- Flujo con 3 vueltas (escenario exigente) y el marcador de la edición ---');
    r = await enviarConEscenario('POST', rutaRed, { ...cuerpoOk, tipoEscrito: 'memorial' }, a.token, 'exigente');
    esperar(r, 202, 'A crea un flujo con el escenario exigente');
    const flujoEx = r.data && r.data.id;
    if (flujoEx) {
      const fe = await esperarFlujo(casoA, flujoEx, a.token, 180000);
      ok(!!fe && fe.estado === 'completado' && fe.vuelta === 2, `termina en la vuelta 2: el borrador se corrige como máximo dos veces (${fe && fe.estado} vuelta ${fe && fe.vuelta})`);
      ok(!!fe && !!fe.borradores && fe.borradores.length === 3 && fe.borradores[2].riesgo === 'alto', 'tres versiones; la última con riesgo alto aunque el juez siga exigiendo');
      if (fe && fe.borradores && fe.borradores.length === 3) {
        const ultima = fe.borradores[2].id;
        let e = await request('PUT', `/casos/${casoA}/borradores/${ultima}`, { contenidoEditado: textoLimpio }, a.token);
        esperar(e, 200, 'A edita la última versión del flujo exigente (texto sin citas)');
        r = await request('POST', `/casos/${casoA}/borradores/${e.data.id}/aprobar`, {}, a.token);
        ok(r.status === 200 && r.data.estado === 'aprobado', 'sin citas pendientes se aprueba sin confirmar nada');
        e = await request('PUT', `/casos/${casoA}/borradores/${ultima}`, { contenidoEditado: 'Otra versión sin citas.' }, a.token);
        r = await request('POST', `/casos/${casoA}/borradores/${e.data.id}/aprobar`, {}, a.token);
        ok(r.status === 409 && !!r.data && r.data.codigo === 'ya_hay_aprobada', 'segunda aprobación en el mismo flujo: 409 ya_hay_aprobada');
      }
      ok(sql(`SELECT count(*) FROM ia_tareas WHERE flujo_id = '${flujoEx}'`)?.[0]?.[0] === '9', 'nueve tareas: tres pasos por tres vueltas, ni una más');
      const todo = sql(`SELECT row_to_json(t)::text FROM ia_tareas t WHERE caso_id = '${casoA}'`);
      ok(!!todo && !todo.join(' ').includes(MARCADOR) && contieneReal(todo.join(' ')).length === 0, 'ia_tareas (contexto y resultado) no trae el texto editado por el abogado ni datos reales');
      const flujosTodo = sql(`SELECT row_to_json(f)::text FROM ia_flujos f WHERE caso_id = '${casoA}'`);
      ok(!!flujosTodo && !flujosTodo.join(' ').includes(MARCADOR), 'ia_flujos tampoco');
    }

    console.log('\n--- Escáner sobre el texto compuesto: seudónimo inventado ---');
    // El prompt v5 del Redactor es más largo: los flujos anteriores agotan el tope diario del usuario de prueba (50 000 tokens estimados).
    sql(`UPDATE ia_auditoria SET tokens_entrada = 0, tokens_salida = 0 WHERE usuario_id = '${a.usuarioId}'`);
    r = await enviarConEscenario('POST', rutaRed, cuerpoOk, a.token, 'inventa');
    esperar(r, 202, 'A crea un flujo con el escenario inventa');
    if (r.data && r.data.id) {
      const fi = await esperarFlujo(casoA, r.data.id, a.token);
      ok(!!fi && fi.estado === 'fallido' && fi.errorCodigo === 'riesgo_residual' && fi.pasoActual === 'contraparte', `el texto compuesto con un seudónimo inventado no sale: el flujo falla con riesgo_residual (${fi && fi.estado} ${fi && fi.errorCodigo} ${fi && fi.pasoActual})`);
      ok(sql(`SELECT count(*) FROM ia_borradores WHERE flujo_id = '${r.data.id}'`)?.[0]?.[0] === '0', 'sin borrador');
      ok(sql(`SELECT count(*) FROM ia_auditoria WHERE caso_id = '${casoA}' AND agente = 'contraparte' AND resultado = 'riesgo_residual' AND tokens_entrada = 0`)?.[0]?.[0] === '1', 'la auditoría registró el bloqueo de la contraparte sin gasto: no hubo llamada al proveedor');
    }

    console.log('\n--- Flujo fallido (proveedor) ---');
    // Los prompts más largos (v4) y los flujos de esta prueba agotan el tope diario del usuario de prueba: se reinicia su consumo.
    sql(`UPDATE ia_auditoria SET tokens_entrada = 0, tokens_salida = 0 WHERE usuario_id = '${a.usuarioId}'`);
    r = await enviarConEscenario('POST', rutaRed, cuerpoOk, a.token, 'fallo');
    esperar(r, 202, 'A crea un flujo con el escenario fallo');
    if (r.data && r.data.id) {
      const ff = await esperarFlujo(casoA, r.data.id, a.token);
      ok(!!ff && ff.estado === 'fallido' && ff.errorCodigo === 'error_proveedor' && ff.pasoActual === 'redactor' && !ff.borradorId, `el flujo queda fallido con su código (${ff && ff.estado} ${ff && ff.errorCodigo})`);
    }
    r = await enviarConEscenario('POST', rutaRed, cuerpoOk, a.token, 'invalido');
    if (r.data && r.data.id) {
      const fv = await esperarFlujo(casoA, r.data.id, a.token);
      ok(!!fv && fv.estado === 'fallido' && fv.errorCodigo === 'salida_invalida', `una salida que no cumple el esquema: salida_invalida (${fv && fv.errorCodigo})`);
    }
    esperar(await enviarConEscenario('POST', rutaRed, cuerpoOk, a.token, 'no-existe'), 400, 'escenario inválido');

    console.log('\n--- Límites de flujos (429) ---');
    const falso = (casoId, usuarioId) => {
      const f = sql(`INSERT INTO ia_flujos (caso_id, tipo_escrito, documento_ids, estado, creado_por_usuario_id) VALUES ('${casoId}', 'otro', '[]', 'en_curso', '${usuarioId}') RETURNING id`)?.[0]?.[0];
      if (!f) return null;
      const t = sql(`INSERT INTO ia_tareas (caso_id, agente, documento_ids, estado, prompt_version, flujo_id, flujo_vuelta, contexto) VALUES ('${casoId}', 'redactor', '[]', 'procesando', 'v1', '${f}', 0, '{}') RETURNING id`)?.[0]?.[0];
      if (t) sql(`UPDATE ia_flujos SET tarea_actual_id = '${t}' WHERE id = '${f}'`);
      return f;
    };
    const f1 = falso(casoA, a.usuarioId);
    r = await request('POST', rutaRed, cuerpoOk, a.token);
    ok(r.status === 429 && !!r.data && r.data.codigo === 'flujo_en_curso', 'un flujo en curso por caso: 429 flujo_en_curso');
    if (f1) sql(`DELETE FROM ia_flujos WHERE id = '${f1}'`);
    const enCurso = [];
    const casosLimite = [];
    for (let i = 0; i < POR_USUARIO; i++) casosLimite.push(await nuevoCaso(a.token, `limite ${i}`));
    for (const id of casosLimite) enCurso.push(falso(id, a.usuarioId));
    const [casoB1, casoB2] = casosLimite;
    r = await request('POST', rutaRed, cuerpoOk, a.token);
    ok(r.status === 429 && !!r.data && r.data.codigo === 'demasiados_flujos', 'límite de flujos en curso por usuario: 429 demasiados_flujos');
    ok(!!r.data && claves(r.data) === 'codigo,error,message,statusCode', `forma del 429 (${claves(r.data)})`);
    sql(`DELETE FROM ia_flujos WHERE id IN (${enCurso.filter(Boolean).map((i) => `'${i}'`).join(',')})`);

    if (!SIN_RETOMA) {
      console.log('\n--- Retoma de un flujo cuya tarea ya terminó (hasta ~75 s) ---');
      const contenido = {
        titulo: 'Borrador de demanda',
        secciones: [{ titulo: 'Hechos', contenido: 'El [PERSONA_1] pide el divorcio.' }],
        petitorio: ['Se admita.'],
        citas: [],
      };
      const ctx = { tipoEscrito: 'demanda', instrucciones: null, articulos: [], borrador: null, informe: null, evaluacion: null };
      const fr = sql(`INSERT INTO ia_flujos (caso_id, tipo_escrito, documento_ids, estado, creado_por_usuario_id) VALUES ('${casoA}', 'demanda', '["${docA}"]', 'en_curso', '${b.usuarioId}') RETURNING id`)?.[0]?.[0];
      const tr = fr && sql(`INSERT INTO ia_tareas (caso_id, agente, documento_ids, estado, prompt_version, resultado, flujo_id, flujo_vuelta, contexto, creado_por_usuario_id) VALUES ('${casoA}', 'redactor', '["${docA}"]', 'completada', 'v1', ${lit(JSON.stringify(contenido))}::jsonb, '${fr}', 0, ${lit(JSON.stringify(ctx))}::jsonb, '${b.usuarioId}') RETURNING id`)?.[0]?.[0];
      if (tr) {
        sql(`UPDATE ia_flujos SET tarea_actual_id = '${tr}' WHERE id = '${fr}'`);
        const fx = await esperarFlujo(casoA, fr, a.token, 75000);
        ok(!!fx && fx.estado === 'completado' && fx.vuelta === 1, `el orquestador retomó el flujo y lo completó (${fx && fx.estado} vuelta ${fx && fx.vuelta} ${fx && fx.errorCodigo})`);
      } else {
        ok(false, 'no se pudo preparar el flujo para la retoma');
      }
    }

    if (!SIN_RETOMA) {
      console.log('\n--- Flujos que no se quedan en curso (hasta ~45 s) ---');
      const flujoSinResultado = sql(`INSERT INTO ia_flujos (caso_id, tipo_escrito, documento_ids, estado, creado_por_usuario_id) VALUES ('${casoB1}', 'otro', '[]', 'en_curso', '${a.usuarioId}') RETURNING id`)?.[0]?.[0];
      const tareaSinResultado = flujoSinResultado && sql(`INSERT INTO ia_tareas (caso_id, agente, documento_ids, estado, prompt_version, resultado, flujo_id, flujo_vuelta, contexto) VALUES ('${casoB1}', 'redactor', '[]', 'completada', 'v1', NULL, '${flujoSinResultado}', 0, '{}') RETURNING id`)?.[0]?.[0];
      if (tareaSinResultado) sql(`UPDATE ia_flujos SET tarea_actual_id = '${tareaSinResultado}' WHERE id = '${flujoSinResultado}'`);
      const flujoVencido = sql(`INSERT INTO ia_flujos (caso_id, tipo_escrito, documento_ids, estado, creado_por_usuario_id) VALUES ('${casoB2}', 'otro', '[]', 'en_curso', '${a.usuarioId}') RETURNING id`)?.[0]?.[0];
      const tareaVencida = flujoVencido && sql(`INSERT INTO ia_tareas (caso_id, agente, documento_ids, estado, prompt_version, flujo_id, flujo_vuelta, contexto) VALUES ('${casoB2}', 'redactor', '[]', 'procesando', 'v1', '${flujoVencido}', 0, '{}') RETURNING id`)?.[0]?.[0];
      if (tareaVencida) sql(`UPDATE ia_flujos SET tarea_actual_id = '${tareaVencida}', updated_at = LOCALTIMESTAMP - interval '30 minutes' WHERE id = '${flujoVencido}'`);
      if (tareaSinResultado && tareaVencida) {
        const f1 = await esperarFlujo(casoB1, flujoSinResultado, a.token, 60000);
        ok(!!f1 && f1.estado === 'fallido' && f1.errorCodigo === 'error_proveedor', `tarea completada sin resultado: el flujo queda fallido con error_proveedor (${f1 && f1.estado} ${f1 && f1.errorCodigo})`);
        const f2 = await esperarFlujo(casoB2, flujoVencido, a.token, 60000);
        ok(!!f2 && f2.estado === 'fallido' && f2.errorCodigo === 'tiempo_agotado', `flujo sin avance durante mucho más que el tope: fallido con tiempo_agotado (${f2 && f2.estado} ${f2 && f2.errorCodigo})`);
      } else {
        ok(false, 'no se pudieron preparar los flujos de la prueba');
      }
    }

    console.log('\n--- Aislamiento: A no ve nada de B y viceversa ---');
    const casoDeB = await nuevoCaso(b.token, 'B');
    esperar(await request('GET', `/casos/${casoDeB}/redaccion`, null, a.token), 404, 'A no lista los flujos del caso de B');
    esperar(await request('POST', `/casos/${casoDeB}/redaccion`, cuerpoOk, a.token), 404, 'A no crea flujos en el caso de B');
    r = await request('GET', `/casos/${casoDeB}/borradores`, null, b.token);
    ok(r.status === 200 && Array.isArray(r.data) && r.data.length === 0, 'B ve los borradores de su caso (vacío)');
    r = await request('GET', `/casos/${casoA}/redaccion`, null, admin);
    ok(r.status === 200 && Array.isArray(r.data) && r.data.length >= 4, 'el admin ve los flujos de A');
  } finally {
    for (const id of casos) await request('DELETE', `/casos/${id}?definitivo=true`, null, admin);
    sql(`DELETE FROM normas WHERE nombre = ${lit(NORMA)}`);
    const ids = [...new Set(casosAuditados)].filter(Boolean);
    if (ids.length > 0) sql(`DELETE FROM ia_auditoria WHERE caso_id IN (${ids.map((i) => `'${i}'`).join(',')})`);
    for (const c of ids) {
      const dir = path.join(DIR_DOCUMENTOS, c);
      const existe = sql(`SELECT 1 FROM casos WHERE id = '${c}'`);
      if (fs.existsSync(dir) && existe && existe.length === 0) fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
