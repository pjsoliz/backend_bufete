/**
 * scripts/crud-check-documentos.js
 * Verifica los documentos del caso: subida TXT/PDF/DOCX, extracción de texto, duplicado, tipos
 * falsos, tamaño, aislamiento entre dos abogados, descarga y borrado (fila y archivo en disco).
 * Crea registros temporales "ZZ-CHECK ..." y los elimina al terminar.
 * Requiere la migración 003_documentos.sql aplicada.
 * Uso (con el backend corriendo): node scripts/crud-check-documentos.js
 * Si el backend usa DOCUMENTOS_DIR, definir la misma variable al ejecutar el script.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { request, subirArchivo, descargar, ok, esperar, incluye, crearAbogado, ejecutar } = require('./lib/comun');

const DIR_DOCUMENTOS =
  process.env.DOCUMENTOS_DIR || path.resolve(__dirname, '..', '..', 'almacenamiento', 'documentos');
const MAX_BYTES = 15 * 1024 * 1024;
const FRASE = 'Contrato ZZCHECK de prueba sin datos reales';
const MIME = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/** PDF 1.4 mínimo y válido con una línea de texto (xref con desplazamientos reales). */
function crearPdf(texto) {
  const flujo = texto ? `BT /F1 18 Tf 72 720 Td (${texto}) Tj ET` : '';
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${flujo.length} >>\nstream\n${flujo}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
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

/** PDF válido sin texto (página vacía): simula un documento escaneado. */
const crearPdfSinTexto = () => crearPdf('');

/** DOCX mínimo: ZIP sin compresión con las tres partes obligatorias. */
function crearDocx(texto, { sinDocumento = false, bomba = false } = {}) {
  const partes = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${texto}</w:t></w:r></w:p></w:body></w:document>`,
  };
  if (sinDocumento) delete partes['word/document.xml'];
  if (bomba) partes['word/relleno.bin'] = Buffer.alloc(30 * 1024 * 1024);
  const locales = [];
  const centrales = [];
  let offset = 0;
  for (const [nombre, contenido] of Object.entries(partes)) {
    const n = Buffer.from(nombre);
    const d = Buffer.from(contenido);
    const crc = zlib.crc32(d);
    const comprimido = nombre === 'word/relleno.bin';
    const c = comprimido ? zlib.deflateRawSync(d, { level: 9 }) : d;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    if (comprimido) local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(c.length, 18);
    local.writeUInt32LE(d.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    if (comprimido) central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(c.length, 20);
    central.writeUInt32LE(d.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locales.push(local, n, c);
    centrales.push(central, n);
    offset += 30 + n.length + c.length;
  }
  const dirCentral = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(Object.keys(partes).length, 8);
  fin.writeUInt16LE(Object.keys(partes).length, 10);
  fin.writeUInt32LE(dirCentral.length, 12);
  fin.writeUInt32LE(offset, 16);
  return Buffer.concat([...locales, dirCentral, fin]);
}

const archivosDe = (casoId) => {
  const carpeta = path.join(DIR_DOCUMENTOS, casoId);
  return fs.existsSync(carpeta) ? fs.readdirSync(carpeta) : [];
};

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);

  let r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK cliente docs' }, a.token);
  esperar(r, 201, 'A crea un cliente');
  const clienteId = r.data && r.data.id;
  if (!clienteId) return;
  creados.clientes.push(clienteId);
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso docs', clienteId }, a.token);
  esperar(r, 201, 'A crea un caso');
  const casoId = r.data && r.data.id;
  if (!casoId) return;
  const base = `/casos/${casoId}/documentos`;

  console.log('\n--- Subida y extracción ---');
  const txt = Buffer.from(`${FRASE} (txt) ñandú\n`, 'utf8');
  r = await subirArchivo(base, { nombre: 'prueba ñandú.txt', tipo: MIME.txt, contenido: txt }, { tipoDocumento: 'demanda' }, a.token);
  esperar(r, 201, 'A sube un TXT');
  const docTxt = r.data || {};
  ok(docTxt.nombreArchivo === 'prueba ñandú.txt', 'conserva el nombre original (UTF-8)');
  ok(docTxt.tipoDocumento === 'demanda', 'guarda el tipo de documento');
  ok(docTxt.estadoTexto === 'extraido' && docTxt.caracteres > 0, 'TXT con texto extraído');
  ok(docTxt.tamanoBytes === txt.length && docTxt.casoId === casoId && docTxt.creadoPorUsuarioId === a.usuarioId, 'resumen con tamaño, caso y creador');
  const prohibidos = ['rutaArchivo', 'hashSha256', 'textoExtraido', 'textoAnonimizado'];
  ok(prohibidos.every((k) => !(k in docTxt)), 'la respuesta de subida no filtra ruta, hash ni texto');
  ok(archivosDe(casoId).length === 1, 'el archivo quedó en disco (carpeta del caso)');

  const pdf = crearPdf(FRASE);
  r = await subirArchivo(base, { nombre: 'escrito.pdf', tipo: MIME.pdf, contenido: pdf }, {}, a.token);
  esperar(r, 201, 'A sube un PDF');
  const docPdf = r.data || {};
  ok(docPdf.estadoTexto === 'extraido' && docPdf.tipoDocumento === 'otro', 'PDF extraído y tipo por defecto "otro"');

  r = await subirArchivo(base, { nombre: 'memo.docx', tipo: MIME.docx, contenido: crearDocx(FRASE) }, { tipoDocumento: 'memorial' }, a.token);
  esperar(r, 201, 'A sube un DOCX');
  const docDocx = r.data || {};
  ok(docDocx.estadoTexto === 'extraido', 'DOCX extraído');

  r = await subirArchivo(base, { nombre: 'escaneo.pdf', tipo: MIME.pdf, contenido: crearPdfSinTexto() }, {}, a.token);
  esperar(r, 201, 'A sube un PDF sin texto');
  ok(r.data && r.data.estadoTexto === 'sin_texto' && r.data.caracteres === 0, 'PDF sin texto queda en estado sin_texto');

  r = await request('GET', `${base}/${docTxt.id}/texto`, null, a.token);
  ok(r.status === 200 && r.data.texto.includes(FRASE) && r.data.estadoTexto === 'extraido' && r.data.caracteres === r.data.texto.length, 'GET /texto del TXT');
  r = await request('GET', `${base}/${docPdf.id}/texto`, null, a.token);
  ok(r.status === 200 && r.data.texto.includes(FRASE), 'GET /texto del PDF contiene el texto');
  r = await request('GET', `${base}/${docDocx.id}/texto`, null, a.token);
  ok(r.status === 200 && r.data.texto.includes(FRASE), 'GET /texto del DOCX contiene el texto');

  console.log('\n--- Duplicado, tipos y tamaño ---');
  esperar(await subirArchivo(base, { nombre: 'otro-nombre.txt', tipo: MIME.txt, contenido: txt }, {}, a.token), 409, 'mismo contenido en el mismo caso');
  esperar(await subirArchivo(base, { nombre: 'falso.pdf', tipo: MIME.pdf, contenido: Buffer.from('esto no es un pdf') }, {}, a.token), 400, 'PDF falso (firma inválida)');
  esperar(await subirArchivo(base, { nombre: 'falso.docx', tipo: MIME.docx, contenido: Buffer.from('no es un zip') }, {}, a.token), 400, 'DOCX falso (firma inválida)');
  esperar(await subirArchivo(base, { nombre: 'binario.txt', tipo: MIME.txt, contenido: Buffer.from([0xff, 0xfe, 0x00, 0x80, 0x81]) }, {}, a.token), 400, 'TXT que no es UTF-8');
  esperar(await subirArchivo(base, { nombre: 'sin-documento.docx', tipo: MIME.docx, contenido: crearDocx('x', { sinDocumento: true }) }, {}, a.token), 400, 'ZIP sin word/document.xml renombrado a .docx');
  const bomba = crearDocx('x', { bomba: true });
  ok(bomba.length < 15 * 1024 * 1024, `la bomba de prueba pesa poco (${bomba.length} bytes)`);
  esperar(await subirArchivo(base, { nombre: 'bomba.docx', tipo: MIME.docx, contenido: bomba }, {}, a.token), 400, 'DOCX con proporción de compresión exagerada');
  esperar(await subirArchivo(base, { nombre: 'programa.exe', tipo: 'application/octet-stream', contenido: Buffer.from('MZ....') }, {}, a.token), 400, 'extensión no permitida');
  esperar(await subirArchivo(base, { nombre: 'mime.pdf', tipo: 'text/plain', contenido: pdf }, {}, a.token), 400, 'MIME que no coincide con la extensión');
  esperar(await subirArchivo(base, { nombre: 'otro.txt', tipo: MIME.txt, contenido: Buffer.from('distinto') }, { tipoDocumento: 'inventado' }, a.token), 400, 'tipoDocumento inválido');
  esperar(await subirArchivo(base, null, {}, a.token), 400, 'sin archivo');
  r = await subirArchivo(base, { nombre: 'generico.pdf', tipo: 'application/octet-stream', contenido: crearPdf('Generico ZZCHECK') }, {}, a.token);
  esperar(r, 201, 'PDF válido con MIME application/octet-stream');
  const docGenerico = r.data || {};
  r = await subirArchivo(base, { nombre: 'param.txt', tipo: 'text/plain; charset=utf-8', contenido: Buffer.from('con parametros ZZCHECK') }, {}, a.token);
  esperar(r, 201, 'TXT con MIME text/plain; charset=utf-8');
  const docParam = r.data || {};
  esperar(await subirArchivo(base, { nombre: 'grande.txt', tipo: MIME.txt, contenido: Buffer.alloc(MAX_BYTES + 1, 0x61) }, {}, a.token), 413, 'archivo de más de 15 MB');
  ok(archivosDe(casoId).length === 6, 'los rechazados no dejaron archivos en disco');

  console.log('\n--- GET /casos/:id y listado ---');
  r = await request('GET', `/casos/${casoId}`, null, a.token);
  ok(r.status === 200 && Array.isArray(r.data.documentos) && r.data.documentos.length === 6, 'el caso lista sus 6 documentos');
  const claves = (r.data.documentos || []).flatMap((d) => Object.keys(d));
  ok(prohibidos.every((k) => !claves.includes(k)), 'GET /casos/:id no incluye ruta, hash ni texto');
  ok(!JSON.stringify(r.data).includes(FRASE), 'GET /casos/:id no contiene el texto de los documentos');
  ok((r.data.actuaciones || []).filter((x) => x.tipo === 'documento').length === 6, 'cada subida dejó una actuación del caso');
  const descripciones = (r.data.actuaciones || []).filter((x) => x.tipo === 'documento').map((x) => x.descripcion || '');
  ok(descripciones.every((x) => !/\.(txt|pdf|docx)/i.test(x) && !/ñandú|prueba|escrito|memo|escaneo|generico|param/.test(x)), 'las actuaciones no contienen el nombre del archivo');
  ok(descripciones.includes('Documento (Demanda) agregado'), 'la actuación usa la etiqueta del tipo («Documento (Demanda) agregado»)');
  r = await request('GET', base, null, a.token);
  ok(r.status === 200 && r.data.length === 6 && incluye(r, docTxt.id), 'GET lista los documentos');
  ok(r.data.every((d) => prohibidos.every((k) => !(k in d))), 'el listado no filtra ruta, hash ni texto');
  ok(r.data[0].createdAt >= r.data[r.data.length - 1].createdAt, 'recientes primero');

  console.log('\n--- Aislamiento (B recibe 404) ---');
  esperar(await request('GET', base, null, b.token), 404, 'B lista los documentos del caso de A');
  esperar(await request('GET', `${base}/${docTxt.id}/texto`, null, b.token), 404, 'B lee el texto');
  esperar(await request('GET', `${base}/${docTxt.id}/archivo`, null, b.token), 404, 'B descarga el archivo');
  esperar(await request('DELETE', `${base}/${docTxt.id}`, null, b.token), 404, 'B borra el documento');
  esperar(await subirArchivo(base, { nombre: 'b.txt', tipo: MIME.txt, contenido: Buffer.from('subida de B') }, {}, b.token), 404, 'B sube al caso de A');
  r = await request('GET', `/casos/${casoId}`, null, b.token);
  esperar(r, 404, 'B abre el caso de A');
  esperar(await request('GET', base), 401, 'sin token');
  esperar(await request('GET', `/casos/${casoId}/documentos/00000000-0000-4000-8000-000000000000/texto`, null, a.token), 404, 'documento inexistente');
  esperar(await request('GET', `${base}/${docTxt.id}/texto`, null, admin), 200, 'el admin lee el texto');
  ok(archivosDe(casoId).length === 6, 'nada de B quedó en disco');

  console.log('\n--- Descarga ---');
  let d = await descargar(`${base}/${docTxt.id}/archivo`, a.token);
  ok(d.status === 200 && d.buffer.equals(txt), 'A descarga el TXT idéntico al original');
  const cd = d.headers.get('content-disposition') || '';
  ok(cd.startsWith('attachment') && cd.includes("filename*=UTF-8''prueba%20%C3%B1and%C3%BA.txt"), 'Content-Disposition attachment con filename* codificado');
  ok(d.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options: nosniff');
  d = await descargar(`${base}/${docPdf.id}/archivo`, a.token);
  ok(d.status === 200 && d.buffer.equals(pdf) && d.headers.get('content-type') === MIME.pdf, 'A descarga el PDF idéntico');

  console.log('\n--- Mismo archivo en otro caso, borrado ---');
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso docs 2', clienteId }, a.token);
  const caso2 = r.data && r.data.id;
  if (caso2) {
    esperar(await subirArchivo(`/casos/${caso2}/documentos`, { nombre: 'prueba.txt', tipo: MIME.txt, contenido: txt }, {}, a.token), 201, 'el mismo archivo se admite en otro caso');
  }

  esperar(await request('DELETE', `${base}/${docTxt.id}`, null, a.token), 200, 'A borra el TXT');
  esperar(await request('GET', `${base}/${docTxt.id}/texto`, null, a.token), 404, 'el documento borrado ya no existe');
  ok(archivosDe(casoId).length === 5, 'el archivo se eliminó del disco');
  r = await request('GET', `/casos/${casoId}`, null, a.token);
  ok(r.data.documentos.length === 5 && r.data.actuaciones.some((x) => x.tipo === 'documento' && x.titulo === 'Documento eliminado'), 'el caso registra el borrado');
  esperar(await subirArchivo(base, { nombre: 'prueba.txt', tipo: MIME.txt, contenido: txt }, {}, a.token), 201, 'tras borrar se puede volver a subir');

  console.log('\n--- Borrar caso y cliente elimina sus archivos ---');
  esperar(await request('DELETE', `/casos/${casoId}?definitivo=true`, null, admin), 200, 'el admin borra el caso con documentos');
  ok(!fs.existsSync(path.join(DIR_DOCUMENTOS, casoId)), 'la carpeta del caso borrado ya no está en disco');
  if (caso2) {
    ok(fs.existsSync(path.join(DIR_DOCUMENTOS, caso2)), 'el otro caso conserva su archivo');
    esperar(await request('DELETE', `/clientes/${clienteId}?definitivo=true`, null, admin), 200, 'el admin borra el cliente');
    ok(!fs.existsSync(path.join(DIR_DOCUMENTOS, caso2)), 'borrar el cliente elimina los archivos de sus casos');
  }

  // Limpieza de seguridad por si alguna comprobación anterior falló.
  for (const id of [casoId, caso2].filter(Boolean)) {
    await request('DELETE', `/casos/${id}?definitivo=true`, null, admin);
    if (fs.existsSync(path.join(DIR_DOCUMENTOS, id))) fs.rmSync(path.join(DIR_DOCUMENTOS, id), { recursive: true, force: true });
  }
});
