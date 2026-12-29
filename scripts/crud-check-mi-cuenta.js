/**
 * scripts/crud-check-mi-cuenta.js
 * Lo que el abogado ve y hace con su cuenta (Fase 12, paso 3):
 * - su suscripción y sus pagos, sin lo que es del administrador;
 * - vencida: 7 días de gracia con todo abierto (salvo la IA) y después solo lectura en TODAS las rutas que escriben (la
 *   lista sale del OpenAPI, así que una ruta nueva queda comprobada sola);
 * - exportar: ZIP con tablas, archivos, escritos y conversaciones, solo lo suyo y con su contraseña;
 * - borrar: no queda nada en la base ni en el disco, y lo de otro abogado sigue intacto.
 * Requisitos: migración 022, IA_PROVEEDOR=falso y `docker exec ... psql`. Uso: node scripts/crud-check-mi-cuenta.js
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { request, subirArchivo, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const BASE = process.env.API_BASE_URL || 'http://localhost:3000/api';
const DIR = process.env.DOCUMENTOS_DIR || path.resolve(__dirname, '..', '..', 'almacenamiento', 'documentos');
const ID = '00000000-0000-4000-8000-000000000000';
const CLAVE = 'Check12345';
const sql = (consulta) =>
  execFileSync('docker', ['exec', process.env.PG_CONTENEDOR || 'bufete-postgres', 'psql', '-U', process.env.DB_USERNAME || 'postgres',
    '-d', process.env.DB_DATABASE || 'bufete_genesis', '-v', 'ON_ERROR_STOP=1', '-Atq', '-c', consulta], { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } }).trim();
const hoy = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
const mas = (dias) => new Date(Date.parse(`${hoy}T00:00:00Z`) + dias * 864e5).toISOString().slice(0, 10);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const claves = (o) => Object.keys(o || {}).sort().join();

async function exportar(token, contrasena = CLAVE) {
  const r = await fetch(`${BASE}/mi-cuenta/exportar`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ contrasena }),
  });
  return { status: r.status, headers: r.headers, buffer: Buffer.from(await r.arrayBuffer()) };
}

/** Un cliente con caso, documento, cita, bloqueo, escrito y conversación. */
async function sembrar(abogado, creados, marca) {
  const cliente = (await request('POST', '/clientes', { nombreCompleto: `=ZZ-CHECK ${marca}`, telefono: '70000123', ci: `${Date.now()}`.slice(-8), notas: `línea 1\nlínea; "2" ${marca}` }, abogado.token)).data;
  creados.clientes.push(cliente.id);
  const caso = (await request('POST', '/casos', { titulo: `ZZ-CHECK caso ${marca}`, clienteId: cliente.id }, abogado.token)).data;
  const contenido = Buffer.from(`Documento ficticio de ${marca}`);
  for (let i = 0; i < 2; i++) {
    const d = await subirArchivo(`/casos/${caso.id}/documentos`, { nombre: 'prueba.txt', tipo: 'text/plain', contenido: Buffer.concat([contenido, Buffer.from(` n.${i}`)]) }, { tipoDocumento: 'prueba' }, abogado.token);
    if (d.status !== 201) throw new Error(`documento ${d.status} ${JSON.stringify(d.data)}`);
  }
  const [cita] = sql(`INSERT INTO citas (origen, area_derecho_id, tipo_cita_id, cliente_id, abogado_id, fecha, hora, descripcion, caso_id) VALUES ('panel_web', (SELECT id FROM areas_derecho LIMIT 1), (SELECT id FROM tipos_cita LIMIT 1), '${cliente.id}', '${abogado.id}', '${mas(3)}', '10:00', 'cita ${marca}', '${caso.id}') RETURNING id`).split('\n');
  sql(`INSERT INTO bloqueos_horario (abogado_id, fecha_inicio, fecha_fin, motivo) VALUES ('${abogado.id}', '${mas(5)}', '${mas(5)}', 'bloqueo ${marca}')`);
  const flujo = sql(`INSERT INTO ia_flujos (caso_id, tipo_escrito, documento_ids, estado, paso_actual) VALUES ('${caso.id}', 'memorial', '[]', 'completado', 'juez') RETURNING id`).split('\n')[0];
  sql(`INSERT INTO ia_borradores (caso_id, flujo_id, version, contenido_anonimo, citas, contenido_editado) VALUES ('${caso.id}', '${flujo}', 1, '{}', '[]', 'Escrito de ${marca}')`);
  const conv = (await request('POST', '/agente/conversaciones', {}, abogado.token)).data;
  await request('POST', `/agente/conversaciones/${conv.id}/mensajes`, { texto: '¿Qué requisitos tiene el divorcio?' }, abogado.token);
  await dormir(2500);
  const admision = sql(`INSERT INTO casos (codigo_caso, titulo, abogado_id, estado) VALUES ('ZZ-ADM-${marca}-${Date.now()}', 'admisión ${marca}', '${abogado.id}', 'admision') RETURNING id`).split('\n')[0];
  return { cliente, caso, cita, conv, admision };
}

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const vencer = async (dias) => {
    const planId = (await request('GET', '/planes', null, admin)).data.find((p) => p.activo).id;
    return request('PUT', `/suscripciones/${a.usuarioId}`, { planId, enPrueba: false, venceEl: mas(dias) }, admin);
  };
  try {
    console.log('--- mi suscripción ---');
    let r = await request('GET', '/mi-cuenta/suscripcion', null, a.token);
    ok(claves(r.data) === 'contacto,diasRestantes,enPrueba,estado,fase,plan,soloLecturaDesde,tokensUsados,ultimaExportacion,venceEl', `forma (${claves(r.data)})`);
    ok(r.data.fase === 'vigente' && r.data.soloLecturaDesde === mas(14 + 8) && r.data.ultimaExportacion === null, `solo lectura al octavo día de vencer (${r.data.soloLecturaDesde})`);
    esperar(await request('GET', '/mi-cuenta/suscripcion', null, admin), 403, 'el admin no tiene «mi cuenta»');
    esperar(await request('GET', '/mi-cuenta/suscripcion'), 401, 'sin token');
    const planId = r.data.plan.id;
    await request('POST', `/suscripciones/${a.usuarioId}/pagos`, { planId, meses: 1, monto: 150, metodo: 'qr' }, admin);
    r = await request('GET', '/mi-cuenta/pagos', null, a.token);
    ok(r.data.length === 1 && r.data[0].monto === 150 && !('anulable' in r.data[0]) && !('anuladoMotivo' in r.data[0]), 've sus pagos, sin las notas del administrador');
    ok((await request('GET', '/mi-cuenta/pagos', null, b.token)).data.length === 0, 'y no los de otro');

    const da = await sembrar(a, creados, 'alfa');
    const db = await sembrar(b, creados, 'beta');
    // Un cliente de A con una cita de B: al borrar A, la cita de B no puede desaparecer.
    const compartido = (await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK compartido', telefono: '70000777', direccion: 'Calle falsa 1' }, a.token)).data;
    sql(`INSERT INTO citas (origen, area_derecho_id, tipo_cita_id, cliente_id, abogado_id, fecha, hora, descripcion) VALUES ('panel_web', (SELECT id FROM areas_derecho LIMIT 1), (SELECT id FROM tipos_cita LIMIT 1), '${compartido.id}', '${b.id}', '${mas(4)}', '11:00', 'cita ajena')`);

    console.log('\n--- gracia ---');
    r = await vencer(-1);
    ok(r.data.fase === 'gracia' && r.data.estado === 'vencida', 'ayer: en gracia');
    esperar(await request('PUT', `/clientes/${da.cliente.id}`, { ocupacion: 'gracia' }, a.token), 200, 'primer día de gracia: puede editar');
    await vencer(-7);
    esperar(await request('PUT', `/clientes/${da.cliente.id}`, { ocupacion: 'gracia 7' }, a.token), 200, 'séptimo día: todavía puede editar');

    console.log('\n--- solo lectura ---');
    r = await vencer(-8);
    ok(r.data.fase === 'lectura' && r.data.soloLecturaDesde === hoy, 'octavo día: solo lectura');
    r = await request('PUT', `/clientes/${da.cliente.id}`, { ocupacion: 'no' }, a.token);
    ok(r.status === 403 && r.data.codigo === 'suscripcion_solo_lectura', `editar -> 403 (${r.status} ${r.data.codigo})`);
    const doc = await (await fetch(`${BASE}/docs-json`)).json();
    const escrituras = Object.entries(doc.paths).flatMap(([ruta, metodos]) => Object.keys(metodos).filter((m) => m !== 'get')
      .map((m) => [m.toUpperCase(), ruta.replace(/^\/api/, '').replace(/\{[^}]+\}/g, ID)])).filter(([, x]) => !/^\/(auth\/|mi-cuenta\/|legal\/aceptacion$)/.test(x));
    const abiertas = [];
    for (const [m, x] of escrituras) if ((await request(m, x, null, a.token)).status !== 403) abiertas.push(`${m} ${x}`);
    ok(escrituras.length >= 40 && abiertas.length === 0, `las ${escrituras.length} rutas que escriben responden 403 ${abiertas.join(' | ')}`);
    for (const x of ['/clientes', '/casos', '/citas', `/casos/${da.caso.id}`, `/casos/${da.caso.id}/documentos`, '/agente/conversaciones', '/reportes/mi-desempeno', '/mi-cuenta/suscripcion', '/mi-cuenta/datos']) {
      esperar(await request('GET', x, null, a.token), 200, `consultar ${x.replace(da.caso.id, ':id')}`);
    }
    esperar(await request('PUT', '/auth/perfil', { nombreCompleto: 'ZZ-CHECK usuario a' }, a.token), 200, 'su perfil sí lo puede cambiar');
    esperar(await request('PUT', `/clientes/${db.cliente.id}`, { ocupacion: 'x' }, b.token), 200, 'a otro abogado no le afecta');

    console.log('\n--- exportar ---');
    esperar(await exportar(a.token, 'otra-clave-mala'), 400, 'contraseña equivocada');
    esperar(await exportar(a.token, ''), 400, 'sin contraseña');
    const x = await exportar(a.token);
    ok(x.status === 200 && x.headers.get('content-type') === 'application/zip' && /mis-datos-.*\.zip/.test(x.headers.get('content-disposition')) && x.headers.get('cache-control') === 'no-store', `en solo lectura se puede exportar (${x.status})`);
    const zip = await JSZip.loadAsync(x.buffer, { checkCRC32: true });
    const nombres = Object.keys(zip.files);
    const leer = (n) => zip.file(n).async('string');
    const codigo = da.caso.codigoCaso;
    for (const n of ['LEEME.txt', 'clientes.csv', 'casos.csv', 'citas.csv', 'actuaciones.csv', 'bloqueos.csv', 'documentos.csv', 'datos.json',
      `casos/${codigo}/documentos/prueba.txt`, `casos/${codigo}/documentos/prueba (2).txt`, `casos/${codigo}/escritos/memorial v1 (borrador).docx`]) ok(nombres.includes(n), `contiene ${n.replace(codigo, '<código>')}`);
    ok((await leer(`casos/${codigo}/documentos/prueba.txt`)) === 'Documento ficticio de alfa n.0', 'el archivo sale idéntico');
    const docx = await JSZip.loadAsync(await zip.file(`casos/${codigo}/escritos/memorial v1 (borrador).docx`).async('nodebuffer'));
    ok((await docx.file('word/document.xml').async('string')).includes('Escrito de alfa'), 'el escrito lleva el texto del abogado');
    const chat = nombres.find((n) => n.startsWith('conversaciones/'));
    const textoChat = chat ? await leer(chat) : '';
    ok(textoChat.includes('requisitos tiene el divorcio') && textoChat.includes('Agente:'), 'la conversación, con pregunta y respuesta');
    const csv = await leer('clientes.csv');
    ok(csv.startsWith('\uFEFF') && csv.includes(`'=ZZ-CHECK alfa`) && csv.includes('"línea 1\nlínea; ""2"" alfa"'), 'CSV para Excel: tildes, comillas y sin fórmulas');
    const json = JSON.parse(await leer('datos.json'));
    ok(json.clientes.length === 2 && json.casos.length === 2 && json.casos.some((k) => k.estado === 'admision' && k.cliente === null) && json.citas.length === 1 && json.documentos.length === 2 && json.documentos.every((d) => d.archivo && !('ruta' in d)), 'datos.json cuadra, con la admisión sin cliente, y no enseña rutas del servidor');
    const todo = (await Promise.all(nombres.map(leer))).join('\n');
    ok(!todo.includes('beta') && !todo.includes('cita ajena'), 'nada de otro abogado');
    ok((await request('GET', '/mi-cuenta/suscripcion', null, a.token)).data.ultimaExportacion !== null, 'queda anotada la última copia');
    ok(!/alfa|ZZ-CHECK/.test(sql(`SELECT recuento FROM eventos_cuenta WHERE usuario_id = '${a.usuarioId}'`)), 'el registro solo guarda recuentos');
    fs.rmSync(path.join(DIR, da.caso.id), { recursive: true, force: true });
    const y = await exportar(a.token);
    ok(y.status === 200 && (await (await JSZip.loadAsync(y.buffer)).file('LEEME.txt').async('string')).includes('No se encontró el archivo'), 'si falta un archivo en el disco, lo avisa y exporta el resto');

    console.log('\n--- borrar ---');
    fs.mkdirSync(path.join(DIR, da.caso.id), { recursive: true });
    fs.writeFileSync(path.join(DIR, da.caso.id, 'resto.txt'), 'x');
    const borrar = (cuerpo, token = a.token) => request('POST', '/mi-cuenta/borrar-datos', cuerpo, token);
    esperar(await borrar({ contrasena: CLAVE }), 400, 'sin la palabra');
    esperar(await borrar({ contrasena: CLAVE, confirmacion: 'borrar' }), 400, 'la palabra en minúsculas');
    esperar(await borrar({ contrasena: 'mala-mala-mala', confirmacion: 'BORRAR' }), 400, 'contraseña equivocada');
    esperar(await borrar({ contrasena: CLAVE, confirmacion: 'BORRAR' }, admin), 403, 'el admin no puede');
    ok((await request('GET', '/mi-cuenta/datos', null, a.token)).data.casos === 2, 'los intentos fallidos no borran nada');
    r = await borrar({ contrasena: CLAVE, confirmacion: 'BORRAR' });
    ok(r.status === 200 && r.data.clientes === 2 && r.data.casos === 2 && r.data.documentos === 2 && r.data.conversaciones === 1, `borrado (${JSON.stringify(r.data)})`);
    ok(Object.values((await request('GET', '/mi-cuenta/datos', null, a.token)).data).every((n) => n === 0), 'no queda nada suyo');
    const restos = sql(`SELECT (SELECT count(*) FROM caso_documentos WHERE caso_id='${da.caso.id}') + (SELECT count(*) FROM ia_borradores WHERE caso_id='${da.caso.id}')
      + (SELECT count(*) FROM ia_mensajes WHERE conversacion_id='${da.conv.id}') + (SELECT count(*) FROM ia_tareas WHERE creado_por_usuario_id='${a.usuarioId}')
      + (SELECT count(*) FROM bloqueos_horario WHERE abogado_id='${a.id}') + (SELECT count(*) FROM caso_actuaciones WHERE caso_id='${da.caso.id}')`);
    ok(restos === '0', `ni documentos, escritos, mensajes, tareas o bloqueos (${restos})`);
    ok(!fs.existsSync(path.join(DIR, da.caso.id)), 'ni archivos en el disco');
    ok(sql(`SELECT count(*) FROM citas WHERE cliente_id = '${compartido.id}' AND abogado_id = '${b.id}'`) === '1' && sql(`SELECT coalesce(direccion, 'nada') || coalesce(abogado_id::text, '') FROM clientes WHERE id = '${compartido.id}'`) === 'nada', 'la cita de otro abogado sigue, y del cliente solo queda el contacto');
    const suyos = (await request('GET', '/mi-cuenta/datos', null, b.token)).data;
    ok(suyos.clientes === 1 && suyos.casos === 2 && suyos.documentos === 2 && fs.existsSync(path.join(DIR, db.caso.id)), 'el otro abogado conserva todo');
    r = await request('GET', '/mi-cuenta/suscripcion', null, a.token);
    ok(r.status === 200 && r.data.plan && (await request('GET', '/mi-cuenta/pagos', null, a.token)).data.length === 1, 'la cuenta, la suscripción y los pagos siguen');
    await vencer(30);
    r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK de vuelta', telefono: '70000124' }, a.token);
    esperar(r, 201, 'al renovar vuelve a trabajar');
    creados.clientes.push(r.data.id);
    sql(`DELETE FROM citas WHERE cliente_id = '${compartido.id}'; DELETE FROM clientes WHERE id = '${compartido.id}'`);
  } finally {
    for (const u of [a, b]) {
      sql(`DELETE FROM pagos_suscripcion WHERE usuario_id = '${u.usuarioId}'; DELETE FROM eventos_cuenta WHERE usuario_id = '${u.usuarioId}'; DELETE FROM bloqueos_horario WHERE abogado_id = '${u.id}'; DELETE FROM ia_conversaciones WHERE abogado_id = '${u.id}'; DELETE FROM casos WHERE abogado_id = '${u.id}' AND estado = 'admision'`);
    }
  }
});
