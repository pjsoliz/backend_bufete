/**
 * scripts/crud-check-anonimizacion.js
 * Verifica la anonimización de documentos: flujo completo, 404 entre abogados, 409 sin texto,
 * que el mapa y los datos sembrados nunca aparezcan en una respuesta, ajustes (vuelven a borrador),
 * revisión, consistencia del seudónimo entre dos documentos del caso, auditoría sin contenido y limpieza.
 * Incluye: agregados que solapan (rango unión), quitar solo de rangos exactos, validación de agregados,
 * revisión ligada a la versión (409), revisados que vuelven a borrador, «no es dato» por categoría,
 * edades de menores fuera del mapa, corchetes literales y tope de tamaño (413).
 * Descartar riesgos: solo NOMBRE_PROBABLE y NOMBRE_DICCIONARIO; 400 si no coincide o no es descartable; 404 a otro abogado.
 * Crea registros temporales "ZZ-CHECK ..." y los elimina al terminar. Todos los datos son inventados.
 * Requiere la migración 004_anonimizacion.sql y ANONIMIZACION_CLAVE en el servidor.
 * Uso (con el backend corriendo): node scripts/crud-check-anonimizacion.js
 * Códigos de salida: 0 todo bien, 1 fallos, 2 el servidor no tiene ANONIMIZACION_CLAVE.
 * La parte de base de datos (auditoría, cifrado, cascadas) usa `docker exec bufete-postgres psql`;
 * si no está disponible se avisa y esas comprobaciones quedan sin verificar.
 */
const { execFileSync } = require('child_process');
const { request, subirArchivo, descargar, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const PG_CONTENEDOR = process.env.PG_CONTENEDOR || 'bufete-postgres';
const PG_BASE = process.env.DB_DATABASE || 'bufete_genesis';
const PG_USUARIO = process.env.DB_USERNAME || 'postgres';

/** PDF 1.4 mínimo y válido sin texto (página vacía): simula un documento escaneado. */
function crearPdfSinTexto() {
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << >> >>',
    '<< /Length 0 >>\nstream\n\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objetos.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** Consulta SQL de solo lectura/limpieza en el contenedor; devuelve filas como arreglos o null si no se puede. */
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

const NOMBRE_CLIENTE = 'ZZ-CHECK Eufemia Cusimamani Yapura';
const TEXTO_1 =
  'Demanda de asistencia familiar. La señora Eufemia Cusimamani Yapura, con C.I. 6543210 LP, con domicilio en Calle Las Retamas Nº 88, zona Calacoto, teléfono 72223344 y correo eufemia.zz@example.com, demanda al señor Ramiro Alcázar Torrico, NIT 2056781019, por la pensión del menor Joaquín Alcázar Cusimamani, de 8 años. Cuenta bancaria 1000987654321. Causa N° 2025-00123. Vehículo con placa 4321XYZ. Según el informe de Hermenegildo Tapiquén, el hecho ocurrió en la gestión pasada. Cusimamani firma.\n';
const TEXTO_2 =
  'Memorial. Eufemia Cusimamani Yapura reitera su solicitud contra Ramiro Alcázar Torrico. El menor Joaquín Alcázar Cusimamani asiste al colegio. El informe de Hermenegildo Tapiquén ya consta en autos. Contacto: 72223344. Placa 4321XYZ del vehículo.\n';
const DATOS_BASE = [
  'Eufemia Cusimamani Yapura', 'Cusimamani', '6543210', 'Calle Las Retamas', '72223344',
  'eufemia.zz@example.com', 'Ramiro Alcázar Torrico', 'Ramiro', '2056781019', 'Joaquín',
  '1000987654321', '2025-00123',
];
const PLACA = '4321XYZ';
const OCULTO = 'Hermenegildo Tapiquén';

const contiene = (obj, valor) => JSON.stringify(obj).includes(valor);
const claves = (obj) => {
  if (Array.isArray(obj)) return obj.flatMap(claves);
  if (obj && typeof obj === 'object') return Object.entries(obj).flatMap(([k, v]) => [k, ...claves(v)]);
  return [];
};
const seudonimoEn = (detalle, texto, valor) => {
  const i = texto.indexOf(valor);
  const e = (detalle.entidades || []).find((x) => x.inicio <= i && x.fin >= i + valor.length);
  return e ? e.seudonimo : null;
};

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);

  let r = await request('POST', '/clientes', { nombreCompleto: NOMBRE_CLIENTE }, a.token);
  esperar(r, 201, 'A crea un cliente');
  const clienteId = r.data && r.data.id;
  if (!clienteId) return;
  creados.clientes.push(clienteId);
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso anonimización', clienteId }, a.token);
  esperar(r, 201, 'A crea un caso');
  const casoId = r.data && r.data.id;
  if (!casoId) return;
  const base = `/casos/${casoId}/documentos`;

  r = await subirArchivo(base, { nombre: 'uno.txt', tipo: 'text/plain', contenido: Buffer.from(TEXTO_1, 'utf8') }, {}, a.token);
  esperar(r, 201, 'A sube el documento 1');
  const doc1 = r.data && r.data.id;
  r = await subirArchivo(base, { nombre: 'dos.txt', tipo: 'text/plain', contenido: Buffer.from(TEXTO_2, 'utf8') }, {}, a.token);
  esperar(r, 201, 'A sube el documento 2');
  const doc2 = r.data && r.data.id;
  r = await subirArchivo(base, { nombre: 'escaneo.pdf', tipo: 'application/pdf', contenido: crearPdfSinTexto() }, {}, a.token);
  esperar(r, 201, 'A sube un PDF sin texto');
  const docVacio = r.data && r.data.id;
  if (!doc1 || !doc2 || !docVacio) return;
  const an = (id) => `${base}/${id}/anonimizacion`;

  console.log('\n--- Clave de anonimización ---');
  r = await request('POST', an(doc1), null, a.token);
  if (r.status === 503) {
    const error = new Error(
      `El servidor responde 503 («${r.data && r.data.message}»). Configura ANONIMIZACION_CLAVE en backend_bufete/.env (ver .env.example), reinicia el backend y vuelve a ejecutar.`,
    );
    error.codigoSalida = 2;
    throw error;
  }
  ok(r.status === 201, `POST genera la anonimización -> 201 (obtenido ${r.status})`);
  let d1 = r.data || {};

  console.log('\n--- Antes y después de generar ---');
  esperar(await request('GET', an(docVacio), null, a.token), 404, 'GET sin anonimización generada (documento sin texto)');
  r = await request('GET', base, null, a.token);
  const estadoLista = (id) => (r.data.find((x) => x.id === id) || {}).estadoAnonimizacion;
  ok(['borrador', 'revisado'].includes(estadoLista(doc1)) && ['borrador', 'revisado'].includes(estadoLista(doc2)) && estadoLista(docVacio) === 'sin_anonimizar', 'la lista muestra estadoAnonimizacion (anonimizado al subir / sin_anonimizar sin texto)');
  r = await request('GET', `/casos/${casoId}`, null, a.token);
  ok(r.data.documentos.every((x) => ['sin_anonimizar', 'borrador', 'revisado'].includes(x.estadoAnonimizacion)), 'GET /casos/:id incluye estadoAnonimizacion en cada documento');
  esperar(await request('POST', an(docVacio), null, a.token), 409, 'documento sin texto extraído');

  console.log('\n--- Respuesta de la anonimización ---');
  ok(d1.estado === 'borrador' && d1.version >= 1 && d1.revisadoPor === null && d1.revisadoEn === null, 'estado borrador, versión 1, sin revisión');
  ok(typeof d1.textoAnonimo === 'string' && Array.isArray(d1.entidades) && d1.cobertura && typeof d1.cobertura === 'object', 'trae textoAnonimo, entidades y cobertura');
  ok(Object.keys(d1).sort().join() === 'automatica,cobertura,entidades,estado,revisadoEn,revisadoPor,riesgos,textoAnonimo,version', 'la respuesta tiene exactamente los campos del contrato');
  ok(d1.entidades.every((e) => Object.keys(e).sort().join() === 'categoria,fin,inicio,seudonimo' && /^\[[A-Z_]+_\d+(?: \(\d{4}\))?\]$/.test(e.seudonimo)), 'cada entidad: inicio, fin, categoria, seudonimo («[CATEGORIA_n]»), sin el valor');
  let sensibles = [...DATOS_BASE, PLACA];
  ok(sensibles.every((v) => !d1.textoAnonimo.includes(v)), 'el texto anónimo no contiene ningún dato sembrado detectable');
  ok(!claves(d1).some((k) => /mapa|valor|original/i.test(k)), 'ninguna clave de la respuesta apunta a un mapa o valor real');
  const cats = new Set(d1.entidades.map((e) => e.categoria));
  ok(['PERSONA', 'MENOR', 'CI', 'NIT', 'TELEFONO', 'CORREO', 'DIRECCION', 'PLACA', 'CAUSA', 'CUENTA'].every((c) => cats.has(c)), `detecta las categorías esperadas (${[...cats].join(', ')})`);
  ok(Object.entries(d1.cobertura).every(([c, n]) => d1.entidades.filter((e) => e.categoria === c).length === n), 'la cobertura cuenta las entidades por categoría');
  r = await request('GET', `${base}/${doc1}/texto`, null, a.token);
  const original1 = r.data.texto;
  ok(original1 === TEXTO_1.trim() || original1.includes('Eufemia'), 'GET /texto devuelve el original (único lugar donde se lee)');
  const ci = d1.entidades.find((e) => e.categoria === 'CI');
  ok(ci && original1.slice(ci.inicio, ci.fin) === '6543210 LP', 'inicio/fin son índices UTF-16 (fin exclusivo) sobre el texto de /texto');
  let reconstruido = '';
  let cursor = 0;
  for (const e of d1.entidades) {
    reconstruido += original1.slice(cursor, e.inicio) + e.seudonimo;
    cursor = e.fin;
  }
  ok(reconstruido + original1.slice(cursor) === d1.textoAnonimo, 'texto anónimo = original con cada rango sustituido por su seudónimo');
  r = await request('GET', an(doc1), null, a.token);
  ok(r.status === 200 && r.data.textoAnonimo === d1.textoAnonimo && r.data.version === d1.version, 'GET devuelve lo mismo que POST');
  const respuestasSensibles = [d1, r.data];

  console.log('\n--- Consistencia entre dos documentos del caso ---');
  r = await request('POST', an(doc2), null, a.token);
  esperar(r, 201, 'POST genera el documento 2');
  let d2 = r.data || {};
  respuestasSensibles.push(d2);
  const texto2 = (await request('GET', `${base}/${doc2}/texto`, null, a.token)).data.texto;
  for (const [valor, etiqueta] of [['Eufemia Cusimamani Yapura', 'la clienta'], ['Ramiro Alcázar Torrico', 'la contraparte'], ['Joaquín Alcázar Cusimamani', 'el menor'], ['72223344', 'el teléfono'], [PLACA, 'la placa']]) {
    const s1 = seudonimoEn(d1, original1, valor);
    const s2 = seudonimoEn(d2, texto2, valor);
    ok(!!s1 && s1 === s2, `${etiqueta} recibe el mismo seudónimo en ambos documentos (${s1} / ${s2})`);
  }
  ok(sensibles.every((v) => !d2.textoAnonimo.includes(v)), 'el documento 2 tampoco contiene datos sembrados');

  console.log('\n--- Aislamiento (B recibe 404) ---');
  esperar(await request('GET', an(doc1), null, b.token), 404, 'B lee la anonimización de A');
  esperar(await request('POST', an(doc1), null, b.token), 404, 'B genera sobre un documento de A');
  esperar(await request('PUT', `${an(doc1)}/ajustes`, { quitar: [{ inicio: 0, fin: 3 }] }, b.token), 404, 'B ajusta');
  esperar(await request('POST', `${an(doc1)}/revisar`, null, b.token), 404, 'B revisa');
  esperar(await request('GET', an(doc1)), 401, 'sin token');
  r = await request('GET', an(doc1), null, admin);
  ok(r.status === 200, `el admin lee la anonimización -> 200 (obtenido ${r.status})`);
  esperar(await request('GET', `/casos/${casoId}/documentos/00000000-0000-4000-8000-000000000000/anonimizacion`, null, a.token), 404, 'documento inexistente');

  console.log('\n--- Concurrencia: seis documentos generados a la vez ---');
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso concurrencia', clienteId }, a.token);
  const casoC = r.data && r.data.id;
  if (casoC) {
    const personas = ['Aurelio Mendieta Zeballos', 'Baltasar Quenallata Rocha', 'Clotilde Vilaseca Ortuño', 'Dagoberto Salvatierra Peña', 'Edelmira Catacora Nina', 'Florencio Ancasi Lazarte'];
    const ids = [];
    for (const [i, nombre] of personas.entries()) {
      const texto = 'Declaración del señor ' + nombre + ', teléfono 7' + (1000000 + i * 111111) + '.';
      const sube = await subirArchivo('/casos/' + casoC + '/documentos', { nombre: 'c' + i + '.txt', tipo: 'text/plain', contenido: Buffer.from(texto, 'utf8') }, {}, a.token);
      ids.push({ id: sube.data && sube.data.id, texto, nombre });
    }
    const respuestas = await Promise.all(ids.map((d) => request('POST', '/casos/' + casoC + '/documentos/' + d.id + '/anonimizacion', null, a.token)));
    ok(respuestas.every((x) => x.status === 201), 'las seis generaciones simultáneas responden 201');
    const seudonimos = respuestas.map((x, i) => seudonimoEn(x.data, ids[i].texto, ids[i].nombre));
    ok(seudonimos.every(Boolean) && new Set(seudonimos).size === personas.length, 'seis personas distintas reciben seis seudónimos distintos (' + seudonimos.join(' ') + ')');
    const telefonos = respuestas.map((x, i) => seudonimoEn(x.data, ids[i].texto, ids[i].texto.match(/7\d{6,7}/)[0]));
    ok(telefonos.every(Boolean) && new Set(telefonos).size === personas.length, 'y seis teléfonos distintos, seis seudónimos distintos');
    await request('DELETE', '/casos/' + casoC + '?definitivo=true', null, admin);
    sql("DELETE FROM auditoria_documentos WHERE caso_id='" + casoC + "'");
  }

  console.log('\n--- Validación de ajustes ---');
  const aj = `${an(doc1)}/ajustes`;
  esperar(await request('PUT', aj, {}, a.token), 400, 'ajustes vacíos');
  esperar(await request('PUT', aj, { agregar: [{ inicio: 0, fin: original1.length + 1, categoria: 'PERSONA' }] }, a.token), 400, 'rango fuera del texto');
  esperar(await request('PUT', aj, { agregar: [{ inicio: 10, fin: 10, categoria: 'PERSONA' }] }, a.token), 400, 'rango vacío');
  esperar(await request('PUT', aj, { agregar: [{ inicio: 0, fin: 5, categoria: 'SECRETO' }] }, a.token), 400, 'categoría fuera de la lista blanca');
  esperar(await request('PUT', aj, { quitar: [{ inicio: -1, fin: 5 }] }, a.token), 400, 'inicio negativo');
  esperar(await request('PUT', aj, { agregar: [{ inicio: 0, fin: 5, categoria: 'PERSONA', extra: 1 }] }, a.token), 400, 'campo no permitido');
  esperar(await request('PUT', aj, { quitar: Array.from({ length: 501 }, () => ({ inicio: 0, fin: 1 })) }, a.token), 400, 'más de 500 elementos');
  esperar(await request('PUT', `${an(docVacio)}/ajustes`, { quitar: [{ inicio: 0, fin: 1 }] }, a.token), 404, 'ajustar sin anonimización generada');
  esperar(await request('POST', `${an(docVacio)}/revisar`, null, a.token), 404, 'revisar sin anonimización generada');
  r = await request('GET', an(doc1), null, a.token);
  ok(r.data.version === d1.version && r.data.textoAnonimo === d1.textoAnonimo, 'los rechazados no cambiaron nada');

  console.log('\n--- Revisar y volver a borrador ---');
  r = await request('POST', `${an(doc1)}/revisar`, null, a.token);
  esperar(r, 200, 'A revisa el documento 1');
  ok(r.data.estado === 'revisado' && typeof r.data.revisadoPor === 'string' && r.data.revisadoPor.length > 0 && !/^[0-9a-f-]{36}$/.test(r.data.revisadoPor) && r.data.revisadoEn, 'revisado con nombre legible y fecha');
  ok(r.data.revisadoPor === 'ZZ-CHECK abogado a', `revisadoPor es el nombre del abogado («${r.data.revisadoPor}»)`);
  respuestasSensibles.push(r.data);
  r = await request('GET', base, null, a.token);
  ok(estadoLista(doc1) === 'revisado', 'la lista muestra «revisado»');

  const inicioOculto = original1.indexOf(OCULTO);
  ok(!d1.textoAnonimo.includes('[') || d1.textoAnonimo.includes(OCULTO), 'el nombre fuera de las listas no se detecta solo (el abogado debe agregarlo)');
  r = await request('PUT', aj, { agregar: [{ inicio: inicioOculto, fin: inicioOculto + OCULTO.length, categoria: 'PERSONA' }] }, a.token);
  esperar(r, 200, 'A agrega un dato que el motor no detectó');
  let dAj = r.data || {};
  respuestasSensibles.push(dAj);
  ok(dAj.estado === 'borrador' && dAj.revisadoPor === null && dAj.revisadoEn === null && dAj.version > d1.version, 'un ajuste devuelve el documento a borrador y sube la versión');
  ok(!dAj.textoAnonimo.includes('Hermenegildo') && !dAj.textoAnonimo.includes('Tapiquén'), 'el dato agregado desaparece del texto anónimo');
  const seudoOculto = seudonimoEn(dAj, original1, OCULTO);
  ok(!!seudoOculto && seudoOculto.startsWith('[PERSONA_'), `el dato agregado recibe un seudónimo (${seudoOculto})`);
  sensibles = [...sensibles, OCULTO, 'Hermenegildo', 'Tapiquén'];

  r = await request('POST', an(doc2), null, a.token);
  esperar(r, 201, 'regenerar el documento 2');
  d2 = r.data || {};
  respuestasSensibles.push(d2);
  ok(!d2.textoAnonimo.includes('Hermenegildo') && seudonimoEn(d2, texto2, OCULTO) === seudoOculto, 'lo agregado en un documento se aplica al regenerar el otro (mismo seudónimo)');

  esperar(await request('POST', `${an(doc1)}/revisar`, null, a.token), 200, 'revisar de nuevo');
  r = await request('POST', an(doc1), null, a.token);
  esperar(r, 201, 'regenerar un documento revisado');
  ok(r.data.estado === 'borrador' && r.data.revisadoPor === null, 'regenerar lo devuelve a borrador');
  ok(seudonimoEn(r.data, original1, OCULTO) === seudoOculto, 'regenerar conserva los ajustes del abogado');
  respuestasSensibles.push(r.data);

  const inicioPlaca = original1.indexOf(PLACA);
  r = await request('PUT', aj, { quitar: [{ inicio: inicioPlaca, fin: inicioPlaca + PLACA.length }] }, a.token);
  esperar(r, 200, 'A marca la placa como «no es dato personal»');
  ok(r.data.estado === 'borrador' && r.data.textoAnonimo.includes(PLACA) && !r.data.entidades.some((e) => e.inicio <= inicioPlaca && e.fin > inicioPlaca), 'lo quitado vuelve a verse en el texto y sale de las entidades');
  sensibles = sensibles.filter((v) => v !== PLACA);
  respuestasSensibles.push(r.data);
  r = await request('POST', an(doc1), null, a.token);
  ok(r.data.textoAnonimo.includes(PLACA), 'regenerar recuerda lo quitado (posiciones del documento)');
  r = await request('POST', an(doc2), null, a.token);
  ok(r.data.textoAnonimo.includes(PLACA), 'el valor quitado tampoco se anonimiza en el otro documento (mapa del caso)');
  respuestasSensibles.push(r.data);

  console.log('\n--- Ninguna respuesta filtra datos ni mapa ---');
  r = await request('GET', `/casos/${casoId}`, null, a.token);
  // El caso incluye el nombre del cliente (dato del sistema): se revisan sus documentos y, aparte, las actuaciones.
  respuestasSensibles.push(r.data.documentos);
  ok(!(r.data.actuaciones || []).some((x) => contiene(x, 'Hermenegildo') || /\d{7}/.test(x.descripcion || '')), 'las actuaciones del caso no contienen datos del documento');
  r = await request('GET', base, null, a.token);
  respuestasSensibles.push(r.data);
  respuestasSensibles.push((await request('GET', an(doc1), null, b.token)).data);
  respuestasSensibles.push((await request('PUT', aj, {}, a.token)).data);
  respuestasSensibles.push((await request('POST', an(docVacio), null, a.token)).data);
  // Los datos sembrados que el motor detecta solos no pueden aparecer en ninguna respuesta de anonimización.
  const filtradas = respuestasSensibles.filter((x) => DATOS_BASE.some((v) => contiene(x, v)));
  ok(filtradas.length === 0, `ninguna de ${respuestasSensibles.length} respuestas contiene datos reales sembrados`);
  if (filtradas.length) console.log('   respuestas con datos:', filtradas.map((x) => JSON.stringify(x).slice(0, 120)));
  ok(!respuestasSensibles.some((x) => claves(x).some((k) => /mapa|cifrad/i.test(k))), 'ninguna respuesta incluye claves de mapa o cifrado');

  console.log('\n--- Base de datos: auditoría, cifrado y cascadas ---');
  const columnas = sql("SELECT column_name FROM information_schema.columns WHERE table_name='auditoria_documentos' ORDER BY column_name");
  if (!columnas) {
    console.log('⚠️  No se pudo consultar la base con «docker exec»: auditoría, cifrado y cascadas SIN VERIFICAR');
  } else {
    ok(columnas.map((c) => c[0]).join() === 'accion,caso_id,documento_id,fecha,id,usuario_id,version', 'auditoria_documentos solo tiene ids, acción, versión y fecha');
    await descargar(`${base}/${doc1}/archivo`, a.token);
    const acciones = (sql(`SELECT DISTINCT accion FROM auditoria_documentos WHERE caso_id='${casoId}' ORDER BY accion`) || []).map((x) => x[0]);
    ok(['subir', 'ver_texto', 'descargar', 'anonimizar', 'ajustar', 'revisar', 'ver_anonimizacion'].every((x) => acciones.includes(x)), `la auditoría registra las acciones (${acciones.join(', ')})`);
    const filasAuditoria = (sql(`SELECT row_to_json(a)::text FROM auditoria_documentos a WHERE caso_id='${casoId}'`) || []).join('|');
    ok(filasAuditoria.length > 0 && sensibles.every((v) => !filasAuditoria.includes(v)) && !filasAuditoria.includes('uno.txt'), 'las filas de auditoría no contienen contenido ni nombres de archivo');
    const guardado = (sql(`SELECT entidades::text || ajustes::text || cobertura::text FROM anonimizaciones WHERE documento_id='${doc1}'`) || [[]])[0].join('|');
    ok(guardado.length > 0 && sensibles.every((v) => !guardado.includes(v)), 'entidades y ajustes guardados solo llevan posiciones, categoría y seudónimo');
    const mapa = (sql(`SELECT mapa_cifrado FROM caso_seudonimos WHERE caso_id='${casoId}'`) || [[]])[0][0] || '';
    const bytes = Buffer.from(mapa, 'base64').toString('latin1');
    ok(mapa.length > 40 && !mapa.includes('{') && sensibles.every((v) => !mapa.includes(v) && !bytes.includes(v)) && !bytes.includes('entradas'), 'el mapa del caso está cifrado en la base (no es JSON legible)');

    esperar(await request('DELETE', `${base}/${doc2}`, null, a.token), 200, 'A borra el documento 2');
    ok(sql(`SELECT 1 FROM anonimizaciones WHERE documento_id='${doc2}'`).length === 0, 'borrar el documento borra su anonimización');
    const trasBorrar = sql(`SELECT accion FROM auditoria_documentos WHERE documento_id='${doc2}' AND accion='eliminar'`);
    ok(trasBorrar.length === 1, 'el rastro de auditoría sobrevive al borrado del documento');
    ok(sql(`SELECT 1 FROM caso_seudonimos WHERE caso_id='${casoId}'`).length === 1, 'el mapa del caso sigue mientras exista el caso');
    esperar(await request('DELETE', `/casos/${casoId}?definitivo=true`, null, admin), 200, 'el admin borra el caso');
    ok(sql(`SELECT 1 FROM caso_seudonimos WHERE caso_id='${casoId}'`).length === 0, 'borrar el caso borra su mapa de seudónimos');
    ok(sql(`SELECT 1 FROM anonimizaciones WHERE documento_id='${doc1}'`).length === 0, 'borrar el caso borra las anonimizaciones de sus documentos');
    sql(`DELETE FROM auditoria_documentos WHERE caso_id='${casoId}'`);
    ok(sql(`SELECT 1 FROM auditoria_documentos WHERE caso_id='${casoId}'`).length === 0, 'limpieza: sin filas de auditoría de la prueba');
  }

  console.log('\n--- Ajustes: agregados, quitar, versión de la revisión y revisados desactualizados ---');
  const TD1 =
    'Declaración. El señor Orestes Valverde Cuéllar vive en la Calle Los Cedros Nº 45, zona Norte. Su teléfono es 71112233. El menor Anselmo Rueda Paz, de 7 años, estudia. Mencionó a Zenobio Trujillo Anaya en la audiencia.\n';
  const TD2 =
    'Memorial. Zenobio Trujillo Anaya declaró de nuevo. El señor Orestes Valverde Cuéllar no asistió. Contacto: 71112233. El plazo de 7 años vence pronto.\n';
  const TD3 = 'El escrito cita [PERSONA_1] y [CI_9] como etiquetas literales. Firma el señor Orestes Valverde Cuéllar.\n';
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso ajustes', clienteId }, a.token);
  const casoD = r.data && r.data.id;
  if (casoD) {
    const baseD = '/casos/' + casoD + '/documentos';
    const anD = (id) => baseD + '/' + id + '/anonimizacion';
    const subir = async (nombre, texto) => (await subirArchivo(baseD, { nombre, tipo: 'text/plain', contenido: Buffer.from(texto, 'utf8') }, {}, a.token)).data;
    const dD1 = (await subir('d1.txt', TD1)).id;
    const dD2 = (await subir('d2.txt', TD2)).id;
    const dD3 = (await subir('d3.txt', TD3)).id;
    const g1 = (await request('POST', anD(dD1), null, a.token)).data;
    const g2 = (await request('POST', anD(dD2), null, a.token)).data;
    const g3 = (await request('POST', anD(dD3), null, a.token)).data;
    const ajD = anD(dD1) + '/ajustes';

    // Un agregado que solapa parcialmente una entidad detectada se amplía al rango unión.
    const iniOrestes = TD1.indexOf('Orestes');
    const trozo = 'Valverde Cuéllar vive';
    const iniTrozo = TD1.indexOf(trozo);
    const finTrozo = iniTrozo + trozo.length;
    ok(g1.entidades.some((e) => e.categoria === 'PERSONA' && e.inicio === iniOrestes), 'la persona con disparador «señor» se detecta sola');
    r = await request('PUT', ajD, { agregar: [{ inicio: iniTrozo, fin: finTrozo, categoria: 'PERSONA' }] }, a.token);
    esperar(r, 200, 'agregado que solapa parcialmente una entidad');
    const union = (r.data.entidades || []).find((e) => e.inicio <= iniOrestes && e.fin >= finTrozo);
    ok(union && union.inicio === iniOrestes && union.fin === finTrozo, 'el agregado parcial queda como rango unión (de «Orestes» a «vive»)');
    ok(!/Orestes|Valverde|Cuéllar/.test(r.data.textoAnonimo), 'no queda expuesto ningún trozo del nombre');
    ok(r.data.entidades.every((e) => e === union || e.fin <= union.inicio || e.inicio >= union.fin), 'ninguna otra entidad toca el rango unión');
    let vD1 = r.data.version;

    // Validación de los agregados y de quitar.
    esperar(await request('PUT', ajD, { quitar: [{ inicio: 3, fin: 9 }] }, a.token), 400, 'quitar de un rango arbitrario');
    esperar(await request('PUT', ajD, { quitar: [{ inicio: union.inicio, fin: union.fin - 1 }] }, a.token), 400, 'quitar de un rango que casi coincide');
    const i8 = TD1.indexOf('7 años');
    r = await request('PUT', ajD, { agregar: [{ inicio: i8, fin: i8 + 1, categoria: 'CI' }] }, a.token);
    esperar(r, 400, 'agregado de 1 carácter');
    ok(typeof (r.data && r.data.message) === 'string' && r.data.message.length > 10, 'el 400 trae un mensaje claro (' + (r.data && r.data.message) + ')');
    esperar(await request('PUT', ajD, { agregar: [{ inicio: 0, fin: 63, categoria: 'PERSONA' }] }, a.token), 400, 'persona de 10 palabras');
    esperar(await request('PUT', ajD, { agregar: [{ inicio: 0, fin: 63, categoria: 'MENOR' }] }, a.token), 400, 'menor de 10 palabras');
    esperar(await request('PUT', ajD, { agregar: [{ inicio: 0, fin: 85, categoria: 'PERSONA' }] }, a.token), 400, 'persona de más de 80 caracteres');
    r = await request('GET', anD(dD1), null, a.token);
    ok(r.data.version === vD1, 'los rechazados no cambiaron el documento');

    // Revisión ligada a la versión.
    esperar(await request('POST', anD(dD1) + '/revisar', { version: vD1 - 1 }, a.token), 409, 'revisar con una versión vieja');
    esperar(await request('POST', anD(dD1) + '/revisar', { version: 'abc' }, a.token), 400, 'revisar con una versión que no es entero');
    r = await request('GET', anD(dD1), null, a.token);
    ok(r.data.estado === 'borrador', 'el 409 no revisó el documento');
    r = await request('POST', anD(dD1) + '/revisar', { version: vD1 }, a.token);
    esperar(r, 200, 'revisar con la versión actual');
    ok(r.data.estado === 'revisado', 'queda revisado');
    const filasRev = sql("SELECT version FROM auditoria_documentos WHERE documento_id='" + dD1 + "' AND accion='revisar'");
    if (filasRev) ok(filasRev.length === 1 && Number(filasRev[0][0]) === vD1, 'la auditoría de «revisar» guarda la versión (' + vD1 + ')');
    esperar(await request('POST', anD(dD2) + '/revisar', null, a.token), 200, 'revisar sin cuerpo sigue funcionando');

    // Un ajuste que agrega entradas al mapa devuelve a borrador los otros documentos revisados.
    const iZ = TD1.indexOf('Zenobio Trujillo Anaya');
    ok(g1.textoAnonimo.includes('Zenobio'), 'el nombre sin lista ni disparador no se detecta solo');
    const dD2Antes = (await request('GET', anD(dD2), null, a.token)).data;
    ok(dD2Antes.estado === 'revisado', 'el documento B está revisado antes del ajuste en A');
    r = await request('PUT', ajD, { agregar: [{ inicio: iZ, fin: iZ + 'Zenobio Trujillo Anaya'.length, categoria: 'PERSONA' }] }, a.token);
    esperar(r, 200, 'A agrega un dato nuevo');
    vD1 = r.data.version;
    const vm = sql("SELECT a.version_mapa, c.version FROM anonimizaciones a JOIN caso_seudonimos c ON c.caso_id='" + casoD + "' WHERE a.documento_id='" + dD1 + "'");
    if (vm) ok(vm.length === 1 && Number(vm[0][0]) === Number(vm[0][1]), 'anonimizaciones.version_mapa guarda la versión del mapa con que se generó (' + (vm[0] && vm[0][0]) + ')');
    const dD2Despues = (await request('GET', anD(dD2), null, a.token)).data;
    ok(dD2Despues.estado === 'borrador' && dD2Despues.revisadoPor === null && dD2Despues.revisadoEn === null, 'el ajuste en A devuelve B revisado a borrador');
    ok(dD2Despues.version > dD2Antes.version, 'y sube la versión de B');
    r = await request('GET', baseD, null, a.token);
    ok((r.data.find((x) => x.id === dD2) || {}).estadoAnonimizacion === 'borrador', 'la lista muestra B como borrador');
    esperar(await request('POST', anD(dD2) + '/revisar', { version: dD2Antes.version }, a.token), 409, 'revisar B con la versión que tenía antes del ajuste');

    // Un texto guardado que la guardia ya no aceptaría (cambió el motor o el mapa) no se puede confirmar: se regenera.
    const vigente = (await request('GET', anD(dD2), null, a.token)).data;
    if (sql("UPDATE anonimizaciones SET texto_anonimo = 'texto de un motor anterior' WHERE documento_id='" + dD2 + "'")) {
      esperar(await request('POST', anD(dD2) + '/revisar', { version: vigente.version }, a.token), 409, 'no se confirma un texto obsoleto');
      r = await request('GET', anD(dD2), null, a.token);
      ok(r.data.textoAnonimo === vigente.textoAnonimo && r.data.estado === 'borrador', 'el texto obsoleto se regenera y espera revisión');
      sql("UPDATE anonimizaciones SET texto_anonimo = 'texto de un motor anterior', estado = 'revisado' WHERE documento_id='" + dD2 + "'");
      r = await request('GET', anD(dD2), null, a.token);
      ok(r.data.textoAnonimo === vigente.textoAnonimo && r.data.estado === 'borrador', 'abrir un revisado obsoleto lo devuelve a borrador');
      esperar(await request('POST', anD(dD2) + '/revisar', { version: r.data.version }, a.token), 200, 'y entonces sí se puede confirmar');
    }

    // Quitar un agregado que la detección automática no marcó: solo se deshace, sin «no es dato» del caso.
    r = await request('PUT', ajD, { quitar: [{ inicio: iZ, fin: iZ + 'Zenobio Trujillo Anaya'.length }] }, a.token);
    esperar(r, 200, 'A deshace el agregado');
    ok(r.data.textoAnonimo.includes('Zenobio Trujillo Anaya'), 'en A el nombre vuelve a verse');
    r = await request('POST', anD(dD2), null, a.token);
    ok(!r.data.textoAnonimo.includes('Zenobio'), 'en B sigue anonimizado (no entró a «no es dato» del caso)');
    ok(r.data.textoAnonimo.includes('7 años'), 'la edad de un menor no entra al mapa: «plazo de 7 años» no se reemplaza');
    ok(g1.entidades.some((e) => e.categoria === 'MENOR' && TD1.slice(e.inicio, e.fin).startsWith('7 años')), 'la edad del menor sí se anonimiza en su propio documento');

    // «No es dato» se guarda por categoría y valor; restablecer con agregar lo retira.
    const rD1 = (await request('GET', anD(dD1), null, a.token)).data;
    const tel = rD1.entidades.find((e) => e.categoria === 'TELEFONO');
    ok(!!tel, 'A detecta el teléfono');
    const iT = TD1.indexOf('71112233');
    r = await request('PUT', ajD, { quitar: [{ inicio: tel.inicio, fin: tel.fin }] }, a.token);
    esperar(r, 200, 'A marca el teléfono como «no es dato»');
    ok(r.data.textoAnonimo.includes('71112233'), 'el teléfono se ve en A');
    r = await request('POST', anD(dD2), null, a.token);
    ok(r.data.textoAnonimo.includes('71112233'), 'y en B (valor TELEFONO|71112233 del caso)');
    r = await request('PUT', ajD, { agregar: [{ inicio: iT, fin: iT + 8, categoria: 'TELEFONO' }] }, a.token);
    esperar(r, 200, 'A restablece el teléfono con agregar');
    ok(!r.data.textoAnonimo.includes('71112233'), 'el teléfono vuelve a anonimizarse en A');
    r = await request('POST', anD(dD2), null, a.token);
    ok(!r.data.textoAnonimo.includes('71112233'), 'y en B (se retiró solo esa entrada de «no es dato»)');

    // Corchetes literales del original.
    ok(g3.textoAnonimo.includes('⟦PERSONA_1⟧') && g3.textoAnonimo.includes('⟦CI_9⟧'), 'los «[PERSONA_1]» literales del original se neutralizan con ⟦ ⟧');
    ok(g3.entidades.length > 0 && g3.entidades.every((e) => /^\[[A-Z_]+_\d+(?: \(\d{4}\))?\]$/.test(e.seudonimo)) && g3.entidades.every((e) => g3.textoAnonimo.includes(e.seudonimo)), 'los seudónimos reales conservan los corchetes');
    ok(g2 && g2.estado === 'borrador', 'B se generó en borrador');

    // Tope de tamaño: más de 1.000.000 de caracteres -> 413.
    const grande = 'x '.repeat(500001);
    r = await subirArchivo(baseD, { nombre: 'grande.txt', tipo: 'text/plain', contenido: Buffer.from(grande, 'utf8') }, {}, a.token);
    if (r.status === 201 && r.data && r.data.estadoTexto === 'extraido') {
      esperar(await request('POST', anD(r.data.id), null, a.token), 413, 'documento de más de 1.000.000 de caracteres');
    } else {
      console.log('⚠️  No se pudo subir el documento grande (' + r.status + '): el 413 queda SIN VERIFICAR');
    }
    await request('DELETE', '/casos/' + casoD + '?definitivo=true', null, admin);
    sql("DELETE FROM auditoria_documentos WHERE caso_id='" + casoD + "'");
  }

  console.log('\n--- Etiquetas de formulario y riesgos visibles ---');
  {
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso etiquetas', clienteId }, a.token);
    esperar(r, 201, 'A crea un caso para las etiquetas');
    const casoE = r.data && r.data.id;
    if (!casoE) return;
    const base = `/casos/${casoE}/documentos`;
    const an = (id) => `${base}/${id}/anonimizacion`;
    const TEXTO_F = 'KIT DE 4 CAMARAS 5MP + CAMARA WIFI 5MP + INSTALACION\nCliente:   Sonia     Fecha: 6/10/2026\nDirección:\nEstimado cliente, a continuación le presentamos la cotización.\n';
    const TEXTO_LIMPIO = 'Texto de prueba sin datos personales. Se solicita la revisión del trámite.\n';
    const TEXTO_RIESGO = 'Informe preparado por Hermenegildo Tapiquén para el trámite.\n';
    const subir = async (nombre, texto) => {
      const rr = await subirArchivo(base, { nombre, tipo: 'text/plain', contenido: Buffer.from(texto, 'utf8') }, {}, a.token);
      esperar(rr, 201, 'A sube ' + nombre);
      return rr.data && rr.data.id;
    };
    const dF = await subir('formulario.txt', TEXTO_F);
    const dL = await subir('limpio.txt', TEXTO_LIMPIO);
    const dR = await subir('riesgo.txt', TEXTO_RIESGO);
    if (dF && dL && dR) {
      r = await request('POST', an(dF), null, a.token);
      esperar(r, 201, 'A anonimiza el formulario');
      ok(r.data && !r.data.textoAnonimo.includes('Sonia'), '«Cliente: Sonia» queda anonimizado');
      ok(r.data && /Cliente:\s+\[PERSONA_\d+\]\s+Fecha:/.test(r.data.textoAnonimo), 'se conserva la etiqueta y «Fecha:» queda fuera del nombre');
      ok(r.data && r.data.textoAnonimo.includes('KIT DE 4 CAMARAS 5MP + CAMARA WIFI 5MP'), 'el título en mayúsculas no se altera');
      ok(r.data && Array.isArray(r.data.riesgos) && r.data.riesgos.length === 0, 'riesgos aparece y está vacío cuando no hay nada');
      r = await request('GET', an(dF), null, a.token);
      ok(r.data && Array.isArray(r.data.riesgos) && r.data.riesgos.length === 0, 'GET devuelve riesgos vacío');

      r = await request('POST', an(dL), null, a.token);
      ok(r.data && Array.isArray(r.data.riesgos) && r.data.riesgos.length === 0, 'un texto sin datos tiene riesgos vacío');

      r = await request('POST', an(dR), null, a.token);
      esperar(r, 201, 'A anonimiza un texto con un nombre que el motor no detecta');
      const riesgos = r.data && r.data.riesgos;
      ok(Array.isArray(riesgos) && riesgos.length > 0, 'riesgos señala el dato que quedó en claro');
      if (Array.isArray(riesgos) && riesgos.length > 0) {
        ok(riesgos.every((x) => Object.keys(x).sort().join() === 'categoria,fin,inicio' && Number.isInteger(x.inicio) && x.fin > x.inicio && x.fin <= r.data.textoAnonimo.length), 'cada riesgo trae solo categoria, inicio y fin dentro del texto anonimizado');
        ok(riesgos.some((x) => r.data.textoAnonimo.slice(x.inicio, x.fin).includes('Tapiq')), 'las posiciones apuntan al texto anonimizado');
        ok(!contiene(riesgos, 'Tapiq'), 'riesgos no contiene el valor');
      }
    }

    // Descartar riesgos: solo NOMBRE_PROBABLE y NOMBRE_DICCIONARIO; el resto se anonimiza.
    console.log('\n--- Descartar riesgos ---');
    const TEXTO_TEL = 'Contactar al +591 7 123 456 por favor, ref 987654.\n';
    const dT = await subir('telefono.txt', TEXTO_TEL);
    if (dR && dT) {
      const ajR = an(dR) + '/ajustes';
      const rr = (await request('GET', an(dR), null, a.token)).data;
      const nombre = rr.riesgos.find((x) => x.categoria === 'NOMBRE_PROBABLE');
      ok(!!nombre, 'hay un NOMBRE_PROBABLE que descartar');
      // Se revisa antes para comprobar que descartar invalida «revisado».
      esperar(await request('POST', an(dR) + '/revisar', {}, a.token), 200, 'A marca el documento como revisado');
      // Una posición inventada.
      esperar(await request('PUT', ajR, { descartarRiesgos: [{ inicio: 0, fin: 3 }] }, a.token), 400, 'descartar una posición que no es un riesgo');
      esperar(await request('PUT', ajR, { descartarRiesgos: [{ inicio: nombre.inicio, fin: nombre.fin - 1 }] }, a.token), 400, 'descartar un rango que no coincide exactamente');
      esperar(await request('PUT', ajR, { descartarRiesgos: [{ inicio: 5, fin: 1 }] }, a.token), 400, 'rango invertido');
      // Otro abogado: 404.
      esperar(await request('PUT', ajR, { descartarRiesgos: [{ inicio: nombre.inicio, fin: nombre.fin }] }, b.token), 404, 'B descarta un riesgo de A');
      // El caso aún tiene el riesgo.
      ok((await request('GET', an(dR), null, a.token)).data.riesgos.length > 0, 'tras los intentos fallidos el riesgo sigue');
      // Descartarlo.
      r = await request('PUT', ajR, { descartarRiesgos: [{ inicio: nombre.inicio, fin: nombre.fin }] }, a.token);
      esperar(r, 200, 'A descarta el NOMBRE_PROBABLE');
      ok(r.data && r.data.riesgos.length === 0, 'el riesgo descartado ya no aparece en riesgos');
      ok(r.data && r.data.estado === 'borrador', 'descartar un riesgo devuelve el documento a borrador');
      ok(r.data && Object.keys(r.data).sort().join() === 'automatica,cobertura,entidades,estado,revisadoEn,revisadoPor,riesgos,textoAnonimo,version', 'la respuesta conserva los mismos campos');
      ok(r.data && r.data.textoAnonimo.includes('Tapiq'), 'el texto anónimo no cambia al descartar');
      r = await request('GET', an(dR), null, a.token);
      ok(r.data && r.data.riesgos.length === 0, 'GET sigue sin el riesgo');
      // Sigue descartado tras regenerar (el valor vive en el mapa del caso).
      r = await request('POST', an(dR), null, a.token);
      ok(r.data && r.data.riesgos.length === 0, 'regenerar conserva el descarte');
      // Un texto sin descartes en el mismo caso sigue marcando otros riesgos distintos.
      const guardado = sql("SELECT mapa_cifrado FROM caso_seudonimos WHERE caso_id='" + casoE + "'");
      if (guardado) ok(!guardado.join('|').includes('tapiq'), 'el valor descartado no está en claro en la base');

      r = await request('POST', an(dT), null, a.token);
      esperar(r, 201, 'A anonimiza un texto con un teléfono que el motor no detecta');
      const tel = r.data && r.data.riesgos.find((x) => x.categoria === 'TELEFONO');
      const dig = r.data && r.data.riesgos.find((x) => x.categoria === 'DIGITOS');
      ok(!!tel, 'hay un riesgo TELEFONO');
      if (tel) esperar(await request('PUT', an(dT) + '/ajustes', { descartarRiesgos: [{ inicio: tel.inicio, fin: tel.fin }] }, a.token), 400, 'descartar un TELEFONO');
      if (dig) esperar(await request('PUT', an(dT) + '/ajustes', { descartarRiesgos: [{ inicio: dig.inicio, fin: dig.fin }] }, a.token), 400, 'descartar DIGITOS');
      ok((await request('GET', an(dT), null, a.token)).data.riesgos.length > 0, 'los riesgos no descartables siguen');
    }
    await request('DELETE', '/casos/' + casoE + '?definitivo=true', null, admin);
    sql("DELETE FROM auditoria_documentos WHERE caso_id='" + casoE + "'");
  }

  console.log('\n--- Revisión automática al subir (Fase 9) ---');
  {
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso revisión automática', clienteId }, a.token);
    const casoAuto = r.data && r.data.id;
    if (casoAuto) {
      const baseA = `/casos/${casoAuto}/documentos`;
      const esperarEstado = async (id, maxMs = 20000) => {
        const limite = Date.now() + maxMs;
        let d = null;
        while (Date.now() < limite) {
          const lista = await request('GET', baseA, null, a.token);
          d = Array.isArray(lista.data) ? lista.data.find((x) => x.id === id) : null;
          if (d && (d.estadoAnonimizacion !== 'sin_anonimizar' || d.anonimizacion.error)) return d;
          await new Promise((res) => setTimeout(res, 500));
        }
        return d;
      };
      const subir = async (nombre, texto) => {
        const s = await subirArchivo(baseA, { nombre, tipo: 'text/plain', contenido: Buffer.from(texto, 'utf8') }, {}, a.token);
        return s;
      };
      r = await subir('limpio.txt', `La señora ${NOMBRE_CLIENTE} solicita un régimen de visitas para los hijos menores y la fijación de asistencia familiar mensual.\n`);
      esperar(r, 201, 'A sube un documento con un nombre conocido y sin riesgos');
      ok(!!r.data && r.data.estadoAnonimizacion === 'sin_anonimizar' && !!r.data.anonimizacion && r.data.anonimizacion.automatica === false && r.data.anonimizacion.error === null, 'la subida responde enseguida: sin_anonimizar, automatica false, error null');
      const dLimpio = r.data && r.data.id;
      const rev = await esperarEstado(dLimpio);
      // Con un proveedor de IA real nada se revisa solo: el documento limpio espera la confirmación de una persona.
      const estadoIa = await request('GET', '/ia/estado', null, a.token);
      const automatica = estadoIa.data.proveedor === 'falso';
      const esperado = automatica ? 'revisado' : 'borrador';
      ok(!!rev && rev.estadoAnonimizacion === esperado && rev.anonimizacion.automatica === automatica && rev.anonimizacion.error === null, `en segundo plano queda ${esperado} (${rev && rev.estadoAnonimizacion})`);
      r = await request('GET', `${baseA}/${dLimpio}/anonimizacion`, null, a.token);
      ok(r.status === 200 && r.data.estado === esperado && r.data.automatica === automatica && r.data.revisadoPor === (automatica ? 'Revisión automática' : null), `GET anonimizacion: ${esperado}`);
      r = await request('GET', `/casos/${casoAuto}`, null, a.token);
      ok(r.data && r.data.documentos.every((d) => d.anonimizacion && typeof d.anonimizacion.automatica === 'boolean' && d.anonimizacion.error === null), 'GET /casos/:id trae anonimizacion.automatica y error');
      esperar(await request('GET', `${baseA}/${dLimpio}/anonimizacion`, null, b.token), 404, 'B no ve la anonimización automática de A');
      ok(sql(`SELECT count(*) FROM auditoria_documentos WHERE caso_id = '${casoAuto}' AND accion = 'revision_automatica'`)?.[0]?.[0] === (automatica ? '1' : '0'), 'auditoría: revision_automatica solo si corresponde');
      // Sin ninguna persona detectada no se revisa sola.
      r = await subir('sin-personas.txt', 'Resumen: se solicita un régimen de visitas y la fijación de asistencia familiar mensual.\n');
      const sinP = await esperarEstado(r.data && r.data.id);
      ok(!!sinP && sinP.estadoAnonimizacion === 'borrador' && sinP.anonimizacion.automatica === false, `sin personas detectadas queda en borrador (${sinP && sinP.estadoAnonimizacion})`);
      // Un nombre en MAYÚSCULAS no registrado no se revisa solo.
      r = await subir('mayusculas.txt', `DEMANDANTE: JUSTINA HUANCA TICONA, con domicilio en Calle Junín N° 45. La señora ${NOMBRE_CLIENTE} solicita visitas.\n`);
      const may = await esperarEstado(r.data && r.data.id);
      r = await request('GET', `${baseA}/${may.id}/anonimizacion`, null, a.token);
      ok(r.status === 200 && !/justina|huanca|ticona/i.test(r.data.textoAnonimo), '«DEMANDANTE: JUSTINA HUANCA TICONA» sale seudonimizado (el motor lo detecta; nunca queda en claro)');
      r = await subir('desconocido.txt', `La señora ${NOMBRE_CLIENTE} solicita visitas. Informó el perito KEVLARIX MONTUFAR ZAPANAL en la audiencia.\n`);
      const des = await esperarEstado(r.data && r.data.id);
      ok(!!des && des.estadoAnonimizacion === 'borrador' && des.anonimizacion.automatica === false, `un nombre en MAYÚSCULAS que el motor no conoce no se revisa solo (${des && des.estadoAnonimizacion})`);
      // Con un riesgo residual queda en borrador y no se revisa solo.
      r = await subir('riesgo.txt', TEXTO_1);
      const rie = await esperarEstado(r.data && r.data.id);
      ok(!!rie && rie.estadoAnonimizacion !== 'revisado' && rie.anonimizacion.automatica === false, `un documento con riesgo no se revisa solo (${rie && rie.estadoAnonimizacion})`);
      // Un caso en admisión tampoco se revisa solo.
      r = await request('POST', '/admisiones', {}, a.token);
      const admId = r.data && r.data.id;
      if (admId) {
        const s = await subirArchivo(`/casos/${admId}/documentos`, { nombre: 'adm.txt', tipo: 'text/plain', contenido: Buffer.from(`La señora ${NOMBRE_CLIENTE} solicita visitas.\n`) }, {}, a.token);
        await new Promise((res) => setTimeout(res, 4000));
        const lista = await request('GET', `/casos/${admId}/documentos`, null, a.token);
        const d = Array.isArray(lista.data) ? lista.data.find((x) => x.id === (s.data && s.data.id)) : null;
        ok(!!d && d.estadoAnonimizacion !== 'revisado' && d.anonimizacion.automatica === false, `en una admisión no se revisa sola (${d && d.estadoAnonimizacion})`);
        await request('DELETE', `/admisiones/${admId}`, null, a.token);
      }
      // Un ajuste manual invalida la revisión automática.
      r = await request('GET', `${baseA}/${dLimpio}/anonimizacion`, null, a.token);
      const ent = r.data && r.data.entidades && r.data.entidades[0];
      if (ent) {
        r = await request('PUT', `${baseA}/${dLimpio}/anonimizacion/ajustes`, { quitar: [{ inicio: ent.inicio, fin: ent.fin }] }, a.token);
        ok(r.status === 200 && r.data.estado === 'borrador' && r.data.automatica === false, 'un ajuste manual devuelve el documento a borrador y quita la marca automática');
      }
    }
  }

  // Limpieza de seguridad por si alguna comprobación anterior falló.
  await request('DELETE', `/casos/${casoId}?definitivo=true`, null, admin);
  sql(`DELETE FROM auditoria_documentos WHERE caso_id='${casoId}'`);
});
