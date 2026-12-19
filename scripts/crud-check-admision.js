/**
 * scripts/crud-check-admision.js
 * Verifica el agente de admisión (Fase 6) con el proveedor FALSO y dos abogados:
 * - flujo completo con un documento ficticio: crear admisión, subir, anonimizar, revisar, tarea `admision`,
 *   propuesta rehidratada solo en la respuesta del dueño, nada real en ia_tareas ni en ia_auditoria;
 * - duplicados solo entre los clientes del alcance (teléfono, correo, nombre), máximo 5;
 * - confirmar: caso con código CASO-AAAA-NNNN, estado inicial normal, documentos vinculados, actuación sin datos
 *   personales, auditoría; cliente existente de otro abogado -> 404; una sola confirmación;
 * - el borrador no aparece en GET /casos, estadísticas ni filtros y da 404 en GET/PUT/PATCH/DELETE de /casos;
 *   el estado `admision` no se acepta desde fuera;
 * - aislamiento: B no ve, no confirma y no descarta lo de A;
 * - descartar borra el caso y los archivos; el agente `admision` solo sobre admisiones;
 * - paso a paso: análisis del documento de una admisión (solo dueño, solo revisado, sin respuesta propuesta), candidatos
 *   de la propuesta (cliente coincidente y sus casos activos) y `confirmar-pasos` (cliente existente + caso existente,
 *   cliente nuevo sin caso, caso ajeno 404, cita opcional, transacción y descartar).
 * Todos los datos son inventados; crea registros "ZZ-CHECK ..." y los elimina al terminar (también filas de
 * ia_auditoria). Requisitos: migración 008_admision.sql aplicada, ANONIMIZACION_CLAVE en el servidor, IA_PROVEEDOR=falso
 * y NODE_ENV=development o test (cabecera x-ia-escenario). La parte de base de datos usa `docker exec bufete-postgres psql`.
 * Uso: node scripts/crud-check-admision.js
 * Códigos de salida: 0 todo bien, 1 fallos, 2 el servidor no tiene ANONIMIZACION_CLAVE.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { request, subirArchivo, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const PG_CONTENEDOR = process.env.PG_CONTENEDOR || 'bufete-postgres';
const PG_BASE = process.env.DB_DATABASE || 'bufete_genesis';
const PG_USUARIO = process.env.DB_USERNAME || 'postgres';
const DIR_DOCUMENTOS =
  process.env.DOCUMENTOS_DIR || path.resolve(__dirname, '..', '..', 'almacenamiento', 'documentos');
const BASE_API = process.env.API_BASE_URL || 'http://localhost:3000/api';

/** SQL en el contenedor. Devuelve filas (arreglos) o null si no se puede. */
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

// Documento ficticio de divorcio con asistencia familiar (nombres, CI, teléfono, correo, dos menores, juzgado,
// fechas y montos inventados).
const TEXTO =
  'Demanda de divorcio y asistencia familiar. Yo, Marcelina Quispe Mamani, con C.I. 7654321 LP, con domicilio en Calle Los Pinos Nº 120, zona Sopocachi, teléfono 71234567, correo marcelina.quispe.zz@example.com, demando a mi esposo Ernesto Condori Vargas, con C.I. 5432109 LP, con teléfono 78901234. Nos casamos el 15 de mayo de 2012. De nuestro matrimonio nacieron dos hijos: la menor Lucía Condori Quispe, de 9 años, y el menor Mateo Condori Quispe, de 6 años. Desde el 3 de febrero de 2023 vivimos separados. El demandado percibe un salario de Bs 6.500 mensuales y no cumple con la asistencia familiar. Solicito el divorcio y una asistencia familiar de Bs 2.500 mensuales para mis hijos. Presento esta demanda ante el Juzgado Público de Familia Nº 3 de La Paz, causa Nº 1234/2023.\n';
const TEXTO_BORRADOR = 'Memorial breve de prueba. Se solicita audiencia de conciliación.\n';
const VALORES_REALES = [
  'marcelina', 'quispe', 'mamani', 'ernesto', 'condori', 'vargas', 'lucía', 'lucia', 'mateo', '7654321', '5432109',
  '71234567', '78901234', 'marcelina.quispe.zz@example.com', 'sopocachi', 'los pinos', '15 de mayo', '3 de febrero',
  '6.500', '2.500', 'juzgado público de familia', '1234/2023',
];
const SEUDONIMO = /\[[A-Z_]{1,20}_\d{1,9}(?: \(\d{4}\))?\]/;
const ADVERTENCIA_AJENOS = 'La IA mencionó datos que no estaban en el documento enviado';
const CLAVES_CREADA = 'codigoProvisional,createdAt,id';
const CLAVES_PROPUESTA =
  'advertencias,bienes,camposFaltantes,candidatos,caso,cita,cliente,confianza,duplicados,fechasClave,hechos,hijos,parteCliente,partes';

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const claves = (o) => Object.keys(o || {}).sort().join(',');
const ID_FALSO = '00000000-0000-4000-8000-000000000000';

async function postConEscenario(endpoint, cuerpo, token, escenario) {
  const res = await fetch(BASE_API + endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-ia-escenario': escenario },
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

async function esperarFinal(casoId, tareaId, token, maxMs = 60000) {
  const limite = Date.now() + maxMs;
  let t = null;
  while (Date.now() < limite) {
    const r = await request('GET', `/casos/${casoId}/ia/tareas/${tareaId}`, null, token);
    t = r.data;
    if (t && (t.estado === 'completada' || t.estado === 'fallida')) return t;
    await dormir(500);
  }
  return t;
}

const contieneReal = (texto) => {
  const t = String(texto).toLowerCase();
  return VALORES_REALES.filter((v) => t.includes(v));
};

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const admisiones = []; // { id }: se descartan al final
  const casosAuditados = [];
  const carpetas = [];
  try {
    const crearAdmision = async (token, cuerpo) => {
      const r = await request('POST', '/admisiones', cuerpo || {}, token);
      if (r.status === 201 && r.data) {
        admisiones.push({ id: r.data.id });
        casosAuditados.push(r.data.id);
        carpetas.push(r.data.id);
      }
      return r;
    };

    console.log('\n--- Crear admisión y contrato ---');
    esperar(await request('POST', '/admisiones', {}, null), 401, 'sin token');
    let r = await crearAdmision(a.token, {});
    esperar(r, 201, 'A crea una admisión');
    const adm = r.data && r.data.id;
    if (!adm) return;
    ok(claves(r.data) === CLAVES_CREADA, `respuesta de crear con las claves ${CLAVES_CREADA} (${claves(r.data)})`);
    ok(/^ADM-[0-9a-f]{8}$/.test(r.data.codigoProvisional), 'código provisional ADM-<8 hex>');
    esperar(await crearAdmision(a.token, { abogadoId: 'no-uuid' }), 400, 'abogadoId inválido');
    esperar(await crearAdmision(a.token, { otro: 1 }), 400, 'campo desconocido');
    esperar(await crearAdmision(admin, {}), 400, 'el admin debe indicar abogadoId');
    esperar(await crearAdmision(admin, { abogadoId: ID_FALSO }), 404, 'el admin indica un abogado inexistente');
    r = await crearAdmision(a.token, { abogadoId: b.id });
    esperar(r, 201, 'A manda abogadoId de B: se ignora y se usa el del token');
    if (r.data) {
      const d = await request('GET', `/admisiones/${r.data.id}`, null, a.token);
      ok(d.status === 200 && d.data.abogadoId === a.id, 'la admisión quedó a nombre de A');
      esperar(await request('GET', `/admisiones/${r.data.id}`, null, b.token), 404, 'B no ve la admisión creada con su abogadoId');
    }
    r = await crearAdmision(admin, { abogadoId: b.id });
    esperar(r, 201, 'el admin crea una admisión para B');
    const admDeB = r.data && r.data.id;
    if (admDeB) {
      ok((await request('GET', `/admisiones/${admDeB}`, null, b.token)).status === 200, 'B ve la admisión que el admin le creó');
      ok((await request('GET', `/admisiones/${admDeB}`, null, a.token)).status === 404, 'A no ve la admisión de B');
    }

    console.log('\n--- Lista y detalle (alcance) ---');
    r = await request('GET', '/admisiones', null, a.token);
    esperar(r, 200, 'A lista sus admisiones');
    const fila = Array.isArray(r.data) ? r.data.find((x) => x.id === adm) : null;
    ok(!!fila, 'A ve su admisión en la lista');
    ok(!!fila && fila.numeroDocumentos === 0 && fila.estadoAnonimizacion === 'sin_documentos' && fila.ultimaTarea === null, 'lista: sin documentos ni tarea');
    ok(!!fila && claves(fila) === 'abogadoId,codigoProvisional,createdAt,estadoAnonimizacion,id,numeroDocumentos,ultimaTarea', `lista: claves de cada fila (${claves(fila)})`);
    ok(Array.isArray(r.data) && !r.data.some((x) => x.id === admDeB), 'A no ve la de B en la lista');
    r = await request('GET', '/admisiones', null, b.token);
    ok(Array.isArray(r.data) && !r.data.some((x) => x.id === adm), 'B no ve la de A en la lista');
    r = await request('GET', '/admisiones', null, admin);
    ok(Array.isArray(r.data) && r.data.some((x) => x.id === adm) && r.data.some((x) => x.id === admDeB), 'el admin ve todas');
    r = await request('GET', `/admisiones/${adm}`, null, a.token);
    esperar(r, 200, 'A ve el detalle');
    ok(!!r.data && Array.isArray(r.data.documentos) && r.data.ultimaTarea === null && r.data.estadoAnonimizacion === 'sin_documentos', 'detalle vacío: documentos [] y sin tarea');
    esperar(await request('GET', `/admisiones/${adm}`, null, b.token), 404, 'B no ve el detalle de A');
    esperar(await request('GET', `/admisiones/${adm}/propuesta`, null, b.token), 404, 'B no ve la propuesta de A');
    esperar(await request('GET', '/admisiones/no-es-uuid', null, a.token), 400, 'id no UUID');
    esperar(await request('GET', `/admisiones/${ID_FALSO}`, null, a.token), 404, 'admisión inexistente');

    console.log('\n--- Documento, anonimización y revisión ---');
    const baseDoc = `/casos/${adm}/documentos`;
    const subir = (token, nombre, texto) =>
      subirArchivo(baseDoc, { nombre, tipo: 'text/plain', contenido: Buffer.from(texto, 'utf8') }, {}, token);
    esperar(await subir(b.token, 'ajeno.txt', TEXTO_BORRADOR), 404, 'B no puede subir documentos a la admisión de A');
    r = await subir(a.token, 'divorcio.txt', TEXTO);
    esperar(r, 201, 'A sube el documento ficticio a la admisión');
    const doc = r.data && r.data.id;
    if (!doc) return;
    const an = `${baseDoc}/${doc}/anonimizacion`;
    r = await request('POST', an, null, a.token);
    if (r.status === 503) {
      const error = new Error(`El servidor responde 503 («${r.data && r.data.message}»). Configura ANONIMIZACION_CLAVE y reinicia el backend.`);
      error.codigoSalida = 2;
      throw error;
    }
    esperar(r, 201, 'A anonimiza el documento de la admisión');
    const textoAnonimo = r.data && r.data.textoAnonimo;
    ok(typeof textoAnonimo === 'string' && contieneReal(textoAnonimo).length === 0, `el texto anonimizado no trae datos reales (${contieneReal(textoAnonimo).join(', ')})`);
    // Como en crud-check-ia: la primera pasada llena el mapa y la segunda llega al texto estable que la guardia recalcula.
    r = await request('POST', an, null, a.token);
    esperar(await request('POST', `${an}/revisar`, { version: r.data.version }, a.token), 200, 'A revisa el documento');
    esperar(await request('POST', an, null, b.token), 404, 'B no puede anonimizar el documento de A');
    r = await request('GET', `/admisiones/${adm}`, null, a.token);
    ok(!!r.data && r.data.documentos.length === 1 && r.data.estadoAnonimizacion === 'revisado', 'detalle: un documento, anonimización revisada');
    r = await request('GET', '/admisiones', null, a.token);
    const fila2 = Array.isArray(r.data) ? r.data.find((x) => x.id === adm) : null;
    ok(!!fila2 && fila2.numeroDocumentos === 1 && fila2.estadoAnonimizacion === 'revisado', 'lista: 1 documento, revisado');

    console.log('\n--- Tarea del agente `admision` ---');
    r = await request('GET', `/admisiones/${adm}/propuesta`, null, a.token);
    ok(r.status === 409 && !!r.data && r.data.codigo === 'sin_propuesta', 'sin tarea completada: la propuesta responde 409 con codigo sin_propuesta');
    // Agente `admision` solo sobre admisiones; `resumen` sirve en cualquiera.
    r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK Cliente caso normal' }, a.token);
    esperar(r, 201, 'A crea un cliente');
    const clienteNormal = r.data && r.data.id;
    if (clienteNormal) creados.clientes.push(clienteNormal);
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso normal', clienteId: clienteNormal }, a.token);
    esperar(r, 201, 'A crea un caso normal');
    const casoNormal = r.data && r.data.id;
    if (casoNormal) {
      casosAuditados.push(casoNormal);
      carpetas.push(casoNormal);
      esperar(await request('POST', `/casos/${casoNormal}/ia/tareas`, { agente: 'admision', documentoIds: [doc] }, a.token), 400, 'el agente admision sobre un caso normal -> 400');
    }
    esperar(await request('POST', `/casos/${adm}/ia/tareas`, { agente: 'admision', documentoIds: [doc] }, b.token), 404, 'B no puede lanzar tareas en la admisión de A');
    esperar(await request('POST', `/casos/${adm}/ia/tareas`, { agente: 'admision', documentoIds: [] }, a.token), 400, 'documentoIds vacío');

    r = await request('POST', `/casos/${adm}/ia/tareas`, { agente: 'admision', documentoIds: [doc] }, a.token);
    if (r.status === 422) {
      console.log(`   la guardia bloqueó el documento ficticio: ${r.data && r.data.codigo} ${JSON.stringify(r.data && r.data.riesgos)}`);
    }
    esperar(r, 202, 'A lanza la tarea admision sobre la admisión');
    const tarea1 = r.data && r.data.id;
    if (!tarea1) return;
    esperar(await request('GET', `/casos/${adm}/ia/tareas/${tarea1}`, null, b.token), 404, 'B no ve la tarea de A');
    const t1 = await esperarFinal(adm, tarea1, a.token);
    ok(!!t1 && t1.estado === 'completada' && t1.agente === 'admision' && t1.promptVersion === 'v2', `la tarea termina completada (${t1 && t1.estado} ${t1 && t1.errorCodigo})`);
    r = await request('GET', `/admisiones/${adm}`, null, a.token);
    ok(!!r.data && r.data.ultimaTarea && r.data.ultimaTarea.id === tarea1 && r.data.ultimaTarea.estado === 'completada', 'detalle: última tarea completada');
    ok(!!r.data && r.data.ultimaTarea && !('resultado' in r.data.ultimaTarea), 'detalle: la tarea no lleva resultado');

    console.log('\n--- Clientes existentes para los duplicados ---');
    const nuevoCliente = async (token, datos) => {
      const c = await request('POST', '/clientes', datos, token);
      if (c.status === 201) creados.clientes.push(c.data.id);
      return c.data && c.data.id;
    };
    const dupTel = await nuevoCliente(a.token, { nombreCompleto: 'ZZ-CHECK Otra Persona', telefono: '+591 7123 4567' });
    const dupCorreo = await nuevoCliente(a.token, { nombreCompleto: 'ZZ-CHECK Sin Parecido Uno', email: 'MARCELINA.QUISPE.ZZ@EXAMPLE.COM' });
    const dupNombre = await nuevoCliente(a.token, { nombreCompleto: 'Marcelina Quispe' });
    const noDup = await nuevoCliente(a.token, { nombreCompleto: 'Marcelina', telefono: '70000001' });
    const ajenoTel = await nuevoCliente(b.token, { nombreCompleto: 'ZZ-CHECK Ajeno Tel', telefono: '71234567' });
    const ajenoNombre = await nuevoCliente(b.token, { nombreCompleto: 'Marcelina Quispe Mamani' });

    console.log('\n--- Propuesta ---');
    r = await request('GET', `/admisiones/${adm}/propuesta`, null, a.token);
    esperar(r, 200, 'A pide la propuesta');
    const p = r.data;
    if (!p) return;
    ok(claves(p) === CLAVES_PROPUESTA, `claves de la propuesta (${claves(p)})`);
    ok(p.parteCliente === 0 && p.partes.length === 2, `dos partes, la primera es el cliente (${p.partes && p.partes.length})`);
    ok(p.cliente.nombreCompleto === 'Marcelina Quispe Mamani', `cliente: nombre real (${p.cliente.nombreCompleto})`);
    ok(p.cliente.telefono === '71234567', `cliente: teléfono real (${p.cliente.telefono})`);
    ok(p.cliente.email === 'marcelina.quispe.zz@example.com', `cliente: correo real (${p.cliente.email})`);
    ok(p.partes[1] && p.partes[1].nombre === 'Ernesto Condori Vargas' && p.partes[1].telefono === '78901234', 'la segunda parte es el demandado, con su teléfono');
    ok(p.partes[0].rol === 'demandante' && p.partes[1].rol === 'demandado', 'roles por orden de aparición');
    ok(p.caso.tipoProceso === 'divorcio', `tipo de proceso (${p.caso.tipoProceso})`);
    ok(/Marcelina Quispe Mamani/.test(p.caso.titulo) && p.caso.titulo.startsWith('Divorcio'), `título propuesto (${p.caso.titulo})`);
    ok(typeof p.caso.juzgado === 'string' && /Juzgado/i.test(p.caso.juzgado), `juzgado real (${p.caso.juzgado})`);
    ok(['baja', 'media', 'alta'].includes(p.caso.prioridad), `prioridad válida (${p.caso.prioridad})`);
    ok(p.caso.areaDerechoId === null || typeof p.caso.areaDerechoId === 'string', 'areaDerechoId sugerida o null');
    ok(p.hijos.cantidad === 2 && Array.isArray(p.hijos.edades), `hijos: 2 menores (${p.hijos.cantidad})`);
    ok(p.fechasClave.length >= 1 && p.fechasClave.every((f) => !SEUDONIMO.test(f.fecha)), 'fechas clave rehidratadas');
    ok(Array.isArray(p.hechos) && p.hechos.length > 0 && Array.isArray(p.bienes) && Array.isArray(p.camposFaltantes), 'hechos, bienes y camposFaltantes presentes');
    ok(Object.values(p.confianza).every((n) => typeof n === 'number' && n >= 0 && n <= 1), 'confianza entre 0 y 1');
    ok(!SEUDONIMO.test(JSON.stringify(p)), 'la propuesta no trae ningún seudónimo sin sustituir');
    ok(Array.isArray(p.advertencias) && p.advertencias.length === 0, 'sin advertencias');
    const idsDup = p.duplicados.map((d) => d.id);
    ok(JSON.stringify(idsDup) === JSON.stringify([dupTel, dupCorreo, dupNombre]), `duplicados: teléfono, correo y nombre en ese orden (${p.duplicados.map((d) => d.motivo)})`);
    ok(p.duplicados.map((d) => d.motivo).join() === 'telefono,correo,nombre', 'motivos de los duplicados');
    ok(p.duplicados.every((d) => claves(d) === 'email,id,motivo,nombreCompleto,telefono'), 'claves de cada duplicado');
    ok(!idsDup.includes(noDup) && !idsDup.includes(ajenoTel) && !idsDup.includes(ajenoNombre), 'no hay falsos positivos ni clientes de B');
    esperar(await request('GET', `/admisiones/${adm}/propuesta`, null, b.token), 404, 'B no ve la propuesta de A (con datos reales)');

    // Candidatos: el cliente coincidente (con su motivo) y sus casos activos, solo del abogado de la admisión.
    ok(!!p.candidatos && claves(p.candidatos) === 'casos,cliente', `candidatos: claves casos y cliente (${claves(p.candidatos)})`);
    ok(!!p.candidatos && !!p.candidatos.cliente && p.candidatos.cliente.id === dupTel && p.candidatos.cliente.motivo === 'telefono', 'candidatos.cliente: el cliente coincidente por teléfono, con su motivo');
    ok(!!p.candidatos && JSON.stringify(p.candidatos.cliente) === JSON.stringify(p.duplicados[0]), 'candidatos.cliente es el primero de duplicados');
    ok(!!p.candidatos && Array.isArray(p.candidatos.casos) && p.candidatos.casos.length === 0, 'el cliente coincidente aún no tiene casos activos');
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso activo del coincidente', clienteId: dupTel }, a.token);
    esperar(r, 201, 'A crea un caso activo para el cliente coincidente');
    const casoActivo = r.data && r.data.id;
    if (casoActivo) { casosAuditados.push(casoActivo); carpetas.push(casoActivo); }
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso cerrado del coincidente', clienteId: dupTel }, a.token);
    const casoCerrado = r.data && r.data.id;
    if (casoCerrado) {
      casosAuditados.push(casoCerrado);
      carpetas.push(casoCerrado);
      esperar(await request('PATCH', `/casos/${casoCerrado}/estado`, { estado: 'cerrado' }, a.token), 200, 'A cierra uno de los casos');
    }
    r = await request('GET', `/admisiones/${adm}/propuesta`, null, a.token);
    const casosCand = (r.data && r.data.candidatos && r.data.candidatos.casos) || [];
    ok(casosCand.length === 1 && casosCand[0].id === casoActivo, `candidatos.casos: solo el caso activo, no el cerrado (${casosCand.length})`);
    ok(casosCand.length === 1 && claves(casosCand[0]) === 'codigoCaso,createdAt,estado,id,prioridad,tipoCaso,titulo', `candidatos.casos: claves de cada caso (${claves(casosCand[0])})`);
    r = await request('GET', `/admisiones/${adm}/propuesta`, null, admin);
    ok(r.status === 200 && r.data.candidatos.cliente && r.data.candidatos.cliente.id === dupTel && !JSON.stringify(r.data.candidatos).includes(ajenoTel), 'admin: los candidatos son solo del abogado de la admisión');

    r = await request('GET', `/admisiones/${adm}/propuesta?parte=1`, null, a.token);
    ok(r.status === 200 && r.data.parteCliente === 1 && r.data.cliente.nombreCompleto === 'Ernesto Condori Vargas' && r.data.cliente.telefono === '78901234', 'parte=1 propone al demandado como cliente');
    // El admin solo ve los duplicados del abogado de la admisión, no los de otros abogados.
    r = await request('GET', `/admisiones/${adm}/propuesta`, null, admin);
    ok(r.status === 200 && Array.isArray(r.data.duplicados), 'el admin pide la propuesta');
    ok(r.status === 200 && !r.data.duplicados.some((d) => d.id === ajenoTel || d.id === ajenoNombre), 'admin: los duplicados no incluyen clientes de otro abogado');
    ok(r.status === 200 && r.data.duplicados.some((d) => d.id === dupTel), 'admin: sí incluye los del abogado de la admisión');
    // La propuesta con datos reales solo sale por /propuesta: la tarea de IA no la lleva.
    r = await request('GET', `/casos/${adm}/ia/tareas/${tarea1}`, null, a.token);
    ok(r.status === 200 && r.data.estado === 'completada' && r.data.resultado === null, 'GET tarea admision completada: resultado null');
    ok(r.status === 200 && contieneReal(JSON.stringify(r.data)).length === 0, 'GET tarea admision: sin datos reales');
    r = await request('GET', `/casos/${adm}/ia/tareas`, null, a.token);
    ok(r.status === 200 && r.data.filter((t) => t.agente === 'admision').every((t) => t.resultado === null), 'listado de tareas: admision sin resultado');
    for (const q of ['parte=2', 'parte=99', 'parte=-1', 'parte=abc', 'parte=1.5']) {
      esperar(await request('GET', `/admisiones/${adm}/propuesta?${q}`, null, a.token), 400, `parte inválida (${q})`);
    }
    // Más de 5 coincidencias: se devuelven 5.
    for (let i = 0; i < 5; i++) await nuevoCliente(a.token, { nombreCompleto: `ZZ-CHECK Repetido ${i}`, telefono: '71234567' });
    r = await request('GET', `/admisiones/${adm}/propuesta`, null, a.token);
    ok(r.status === 200 && r.data.duplicados.length === 5, `máximo 5 duplicados (${r.data && r.data.duplicados.length})`);
    const dpAdmin = await request('GET', `/admisiones/${adm}/propuesta`, null, admin);
    ok(dpAdmin.status === 200 && dpAdmin.data.duplicados.length === 5, 'el admin también ve la propuesta');

    console.log('\n--- Nada real en la base: ia_tareas e ia_auditoria ---');
    const filasTarea = sql(`SELECT resultado::text FROM ia_tareas WHERE caso_id = '${adm}'`);
    const filasAud = sql(`SELECT row_to_json(ia_auditoria)::text FROM ia_auditoria WHERE caso_id = '${adm}'`);
    if (filasTarea === null || filasAud === null) {
      ok(false, 'no se pudo consultar la base con docker exec (¿Docker detenido?)');
    } else {
      ok(filasTarea.length >= 1 && contieneReal(filasTarea.join(' ')).length === 0, `ia_tareas.resultado sin datos reales (${contieneReal(filasTarea.join(' ')).join(', ')})`);
      ok(filasTarea.join(' ').includes('[PERSONA_'), 'ia_tareas.resultado guarda seudónimos');
      ok(contieneReal(filasAud.join(' ')).length === 0, 'ia_auditoria sin datos reales');
      ok(filasAud.some((f) => f[0].includes('ver_propuesta_admision')), 'ia_auditoria: ver_propuesta_admision registrado');
      ok(!filasAud.some((f) => f[0].includes('confirmar_admision')), 'todavía no hay confirmar_admision');
    }

    console.log('\n--- Escenarios del proveedor falso ---');
    r = await postConEscenario(`/casos/${adm}/ia/tareas`, { agente: 'admision', documentoIds: [doc] }, a.token, 'invalido');
    esperar(r, 202, 'tarea con escenario invalido');
    const tInv = r.data && (await esperarFinal(adm, r.data.id, a.token));
    ok(!!tInv && tInv.estado === 'fallida' && tInv.errorCodigo === 'salida_invalida', `salida que no cumple el esquema -> salida_invalida (${tInv && tInv.errorCodigo})`);
    r = await request('GET', `/admisiones/${adm}/propuesta`, null, a.token);
    ok(r.status === 200 && r.data.cliente.nombreCompleto === 'Marcelina Quispe Mamani', 'una tarea fallida no cambia la propuesta (última completada)');
    r = await postConEscenario(`/casos/${adm}/ia/tareas`, { agente: 'admision', documentoIds: [doc] }, a.token, 'inventa');
    esperar(r, 202, 'tarea con escenario inventa');
    const tInv2 = r.data && (await esperarFinal(adm, r.data.id, a.token));
    ok(!!tInv2 && tInv2.estado === 'completada', 'la tarea inventa termina completada');
    r = await request('GET', `/admisiones/${adm}/propuesta`, null, a.token);
    ok(r.status === 200 && r.data.advertencias.includes(ADVERTENCIA_AJENOS), 'seudónimo no enviado: advertencia, sin rehidratar');
    ok(r.status === 200 && r.data.partes.some((x) => x.nombre === '[PERSONA_999999]'), 'el seudónimo inventado queda sin sustituir');
    ok(r.status === 200 && r.data.advertencias.length >= 1 && !JSON.stringify(r.data.advertencias).includes('999999'), 'la advertencia no nombra el seudónimo');

    console.log('\n--- Confirmar: validación y alcance ---');
    const conf = `/admisiones/${adm}/confirmar`;
    const casoOk = { titulo: 'ZZ-CHECK Divorcio y asistencia', descripcion: 'Descripción de prueba', prioridad: 'alta' };
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'X' } }, caso: casoOk }, null), 401, 'sin token');
    esperar(await request('POST', conf, {}, a.token), 400, 'cuerpo vacío');
    esperar(await request('POST', conf, { caso: casoOk }, a.token), 400, 'sin cliente');
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'X' } } }, a.token), 400, 'sin caso');
    esperar(await request('POST', conf, { cliente: {}, caso: casoOk }, a.token), 400, 'cliente vacío (ni id ni nuevo)');
    esperar(await request('POST', conf, { cliente: { id: dupTel, nuevo: { nombreCompleto: 'X' } }, caso: casoOk }, a.token), 400, 'cliente con id y nuevo a la vez');
    esperar(await request('POST', conf, { cliente: { id: 'no-uuid' }, caso: casoOk }, a.token), 400, 'cliente.id no UUID');
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: '' } }, caso: casoOk }, a.token), 400, 'nuevo sin nombre');
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'X', email: 'no-es-correo' } }, caso: casoOk }, a.token), 400, 'correo inválido');
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'X' } }, caso: { ...casoOk, titulo: '' } }, a.token), 400, 'título vacío');
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'X' } }, caso: { ...casoOk, prioridad: 'urgente' } }, a.token), 400, 'prioridad inválida');
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'X' } }, caso: { ...casoOk, estado: 'admision' } }, a.token), 400, 'campo estado no permitido');
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'X' } }, caso: { ...casoOk, areaDerechoId: ID_FALSO } }, a.token), 400, 'área de derecho inexistente');
    // Catálogos: tipo inactivo, tipo de otra área y tipo activo del área correcta (se crean y se borran aquí).
    const tmp = { areas: [], tipos: [] };
    try {
      const nuevoArea = await request('POST', '/areas-derecho', { nombre: 'ZZ-CHECK Área 1' }, admin);
      const nuevoArea2 = await request('POST', '/areas-derecho', { nombre: 'ZZ-CHECK Área 2' }, admin);
      if (nuevoArea.status === 201) tmp.areas.push(nuevoArea.data.id);
      if (nuevoArea2.status === 201) tmp.areas.push(nuevoArea2.data.id);
      if (tmp.areas.length === 2) {
        const [area1, area2] = tmp.areas;
        const tInactivo = await request('POST', '/tipos-caso', { areaDerechoId: area1, nombre: 'ZZ-CHECK Tipo inactivo', activo: false }, admin);
        const tActivo = await request('POST', '/tipos-caso', { areaDerechoId: area1, nombre: 'ZZ-CHECK Tipo activo' }, admin);
        for (const t of [tInactivo, tActivo]) if (t.status === 201) tmp.tipos.push(t.data.id);
        if (tmp.tipos.length === 2) {
          const [idInactivo, idActivo] = tmp.tipos;
          const nuevo = { nuevo: { nombreCompleto: 'X' } };
          esperar(await request('POST', conf, { cliente: nuevo, caso: { ...casoOk, tipoCasoId: idInactivo } }, a.token), 400, 'tipo de caso inactivo -> 400');
          esperar(await request('POST', conf, { cliente: nuevo, caso: { ...casoOk, areaDerechoId: area1, tipoCasoId: idInactivo } }, a.token), 400, 'tipo de caso inactivo con área -> 400');
          r = await request('POST', conf, { cliente: nuevo, caso: { ...casoOk, areaDerechoId: area2, tipoCasoId: idActivo } }, a.token);
          esperar(r, 400, 'tipo de caso de otra área -> 400');
          ok(!!r.data && /área/i.test(String(r.data.message)), 'el mensaje explica que el tipo no pertenece al área');
        }
      }
    } finally {
      for (const id of tmp.tipos) await request('DELETE', `/tipos-caso/${id}`, null, admin);
      for (const id of tmp.areas) await request('DELETE', `/areas-derecho/${id}`, null, admin);
    }
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'X' } }, caso: casoOk }, b.token), 404, 'B no puede confirmar la admisión de A');
    esperar(await request('POST', conf, { cliente: { id: ajenoTel }, caso: casoOk }, a.token), 404, 'A no puede vincular un cliente de B');
    esperar(await request('DELETE', `/admisiones/${adm}`, null, b.token), 404, 'B no puede descartar la admisión de A');
    r = await request('GET', `/admisiones/${adm}`, null, a.token);
    ok(r.status === 200 && r.data.documentos.length === 1, 'tras los intentos fallidos la admisión sigue intacta');
    ok(sql(`SELECT count(*) FROM clientes WHERE nombre_completo = 'X'`)?.[0]?.[0] === '0', 'los intentos fallidos no dejaron clientes');

    console.log('\n--- El borrador no existe fuera de /admisiones ---');
    const antes = await request('GET', '/reportes/estadisticas-mes', null, admin);
    r = await request('GET', '/casos', null, admin);
    ok(r.status === 200 && !r.data.some((c) => admisiones.some((x) => x.id === c.id)), 'GET /casos (admin) no incluye admisiones');
    r = await request('GET', '/casos', null, a.token);
    ok(r.status === 200 && !r.data.some((c) => c.id === adm || c.codigoCaso.startsWith('ADM-')), 'GET /casos (A) no incluye admisiones');
    r = await request('GET', '/casos?busqueda=ADM-', null, admin);
    ok(r.status === 200 && r.data.length === 0, 'GET /casos?busqueda=ADM- no encuentra borradores');
    esperar(await request('GET', '/casos?estado=admision', null, admin), 400, 'GET /casos?estado=admision se rechaza');
    esperar(await request('GET', `/casos/${adm}`, null, a.token), 404, 'GET /casos/:id da 404 al borrador (dueño)');
    esperar(await request('GET', `/casos/${adm}`, null, admin), 404, 'GET /casos/:id da 404 al borrador (admin)');
    esperar(await request('PUT', `/casos/${adm}`, { titulo: 'x' }, a.token), 404, 'PUT /casos/:id da 404 al borrador');
    esperar(await request('PATCH', `/casos/${adm}/estado`, { estado: 'en_proceso' }, a.token), 404, 'PATCH /casos/:id/estado da 404 al borrador');
    esperar(await request('POST', `/casos/${adm}/actuaciones`, { tipo: 'nota', titulo: 'x' }, a.token), 404, 'POST /casos/:id/actuaciones da 404 al borrador');
    esperar(await request('DELETE', `/casos/${adm}`, null, admin), 404, 'DELETE /casos/:id da 404 al borrador');
    ok((await request('GET', `/admisiones/${adm}`, null, a.token)).status === 200, 'el borrador sigue existiendo tras los intentos');
    if (casoNormal) {
      esperar(await request('POST', '/casos', { titulo: 'x', clienteId: clienteNormal, estado: 'admision' }, a.token), 400, 'POST /casos con estado admision -> 400');
      esperar(await request('PUT', `/casos/${casoNormal}`, { estado: 'admision' }, a.token), 400, 'PUT /casos con estado admision -> 400');
      esperar(await request('PATCH', `/casos/${casoNormal}/estado`, { estado: 'admision' }, a.token), 400, 'PATCH estado admision -> 400');
    }
    r = await request('GET', '/reportes/estadisticas-mes', null, admin);
    ok(r.status === 200 && JSON.stringify(r.data) === JSON.stringify(antes.data), 'las estadísticas no cambian con los borradores');
    for (const ruta of ['/reportes/casos-mas-solicitados', '/reportes/areas-mas-solicitadas', '/areas-derecho', '/tipos-caso', '/clientes', '/citas']) {
      esperar(await request('GET', ruta, null, admin), 200, `GET ${ruta} sigue respondiendo`);
    }

    console.log('\n--- Confirmar con cliente nuevo ---');
    r = await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'Marcelina Quispe Mamani', telefono: '71234567', email: 'marcelina.quispe.zz@example.com' } }, caso: { ...casoOk, juzgado: 'Juzgado de prueba', nurej: 'NUREJ-ZZ-1' } }, a.token);
    esperar(r, 201, 'A confirma la admisión con un cliente nuevo');
    const caso = r.data;
    if (!caso || !caso.id) return;
    if (caso.clienteId) creados.clientes.push(caso.clienteId);
    ok(caso.id === adm, 'el caso confirmado es la misma fila (los documentos quedan vinculados)');
    ok(/^CASO-\d{4}-\d{4}$/.test(caso.codigoCaso), `código definitivo (${caso.codigoCaso})`);
    ok(caso.estado === 'en_evaluacion' && caso.etapaProcesal === 'inicio' && caso.prioridad === 'alta', 'estado inicial normal y datos del formulario');
    ok(caso.abogadoId === a.id && caso.cliente && caso.cliente.abogadoId === a.id, 'caso y cliente nuevo quedan con el abogado de la admisión');
    ok(caso.juzgado === 'Juzgado de prueba' && caso.nurej === 'NUREJ-ZZ-1', 'juzgado y nurej guardados');
    const hoy = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
    ok(String(caso.fechaInicio).slice(0, 10) === hoy, `fecha de inicio de hoy en Bolivia (${caso.fechaInicio})`);
    ok(Array.isArray(caso.documentos) && caso.documentos.some((d) => d.id === doc), 'el documento sigue vinculado al caso');
    const act = (caso.actuaciones || []).find((x) => x.titulo === 'Caso creado desde admisión');
    ok(!!act && act.tipo === 'creacion', 'actuación «Caso creado desde admisión»');
    ok(!!act && contieneReal(act.descripcion).length === 0, 'la actuación no lleva datos personales');
    esperar(await request('GET', `/casos/${adm}`, null, a.token), 200, 'GET /casos/:id ya responde');
    r = await request('GET', '/casos', null, a.token);
    ok(r.status === 200 && r.data.some((c) => c.id === adm), 'el caso confirmado aparece en GET /casos');
    esperar(await request('GET', `/admisiones/${adm}`, null, a.token), 404, 'GET /admisiones/:id da 404 tras confirmar');
    esperar(await request('POST', conf, { cliente: { nuevo: { nombreCompleto: 'Otro' } }, caso: casoOk }, a.token), 404, 'no se puede confirmar dos veces');
    esperar(await request('DELETE', `/admisiones/${adm}`, null, a.token), 404, 'un caso confirmado no se descarta como admisión');
    esperar(await request('DELETE', `/admisiones/${adm}`, null, admin), 404, 'el admin tampoco descarta un caso confirmado');
    ok(sql(`SELECT count(*) FROM casos WHERE id = '${adm}'`)?.[0]?.[0] === '1', 'tras confirmar, el DELETE no borra el caso');
    ok(sql(`SELECT count(*) FROM caso_documentos WHERE caso_id = '${adm}'`)?.[0]?.[0] !== '0', 'ni sus documentos');
    ok(fs.existsSync(path.join(DIR_DOCUMENTOS, adm)), 'ni sus archivos');
    r = await request('GET', '/admisiones', null, a.token);
    ok(r.status === 200 && !r.data.some((x) => x.id === adm), 'la lista de admisiones ya no lo incluye');
    const aud = sql(`SELECT resultado FROM ia_auditoria WHERE caso_id = '${adm}' AND resultado IN ('confirmar_admision', 'ver_propuesta_admision')`);
    ok(!!aud && aud.some((f) => f[0] === 'confirmar_admision') && aud.some((f) => f[0] === 'ver_propuesta_admision'), 'auditoría: confirmar_admision y ver_propuesta_admision');
    admisiones.splice(admisiones.findIndex((x) => x.id === adm), 1);

    console.log('\n--- Confirmar con un cliente existente ---');
    r = await crearAdmision(a.token, {});
    const adm2 = r.data && r.data.id;
    if (adm2) {
      esperar(await request('POST', `/admisiones/${adm2}/confirmar`, { cliente: { id: ajenoTel }, caso: casoOk }, admin), 400, 'el admin no puede vincular un cliente de otro abogado');
      r = await request('POST', `/admisiones/${adm2}/confirmar`, { cliente: { id: dupTel }, caso: { titulo: 'ZZ-CHECK con cliente existente' } }, a.token);
      esperar(r, 201, 'A confirma con un cliente existente suyo');
      ok(!!r.data && r.data.clienteId === dupTel && /^CASO-\d{4}-\d{4}$/.test(r.data.codigoCaso) && r.data.prioridad === 'media', 'caso vinculado al cliente existente, prioridad por defecto media');
      ok(!!r.data && r.data.codigoCaso !== caso.codigoCaso, 'cada confirmación recibe un código distinto');
      admisiones.splice(admisiones.findIndex((x) => x.id === adm2), 1);
    }

    console.log('\n--- Confirmar todo (cliente, caso y cita en un paso) ---');
    {
      const areas = await request('GET', '/areas-derecho', null, admin);
      const area = Array.isArray(areas.data) ? areas.data.find((x) => x.activo !== false) : null;
      const tipos = area ? await request('GET', `/tipos-caso?areaDerechoId=${area.id}`, null, admin) : null;
      const tipo = tipos && Array.isArray(tipos.data) ? tipos.data.find((x) => x.activo !== false) : null;
      const diaHabil = (desde) => {
        const d = new Date(Date.now() + desde * 86400000);
        while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
        return d.toISOString().slice(0, 10);
      };
      const fecha = diaHabil(21);
      r = await crearAdmision(a.token, {});
      const adm4 = r.data && r.data.id;
      if (adm4 && area && tipo) {
        const todo = `/admisiones/${adm4}/confirmar-todo`;
        const caso4 = { titulo: 'ZZ-CHECK confirmar todo', areaDerechoId: area.id, tipoCasoId: tipo.id };
        const cl = { nuevo: { nombreCompleto: 'ZZ-CHECK Todo Principal' } };
        esperar(await request('POST', todo, { cliente: cl, caso: caso4 }, null), 401, 'confirmar-todo sin token');
        esperar(await request('POST', todo, { cliente: cl, caso: caso4 }, b.token), 404, 'B no puede confirmar-todo la admisión de A');
        esperar(await request('POST', todo, { caso: caso4 }, a.token), 400, 'confirmar-todo sin cliente');
        esperar(await request('POST', todo, { cliente: cl, caso: caso4, cita: { fecha: 'mañana', hora: '10:00' } }, a.token), 400, 'cita con fecha inválida');
        esperar(await request('POST', todo, { cliente: cl, caso: { titulo: 'ZZ-CHECK sin tipo' }, cita: { fecha, hora: '10:00' } }, a.token), 400, 'cita sin área ni tipo de caso');
        esperar(await request('POST', todo, { cliente: cl, caso: caso4, cita: { fecha: '2027-02-31', hora: '10:00' } }, a.token), 400, 'cita el 31 de febrero -> 400');
        esperar(await request('POST', todo, { cliente: { id: ajenoTel }, caso: caso4 }, a.token), 404, 'cliente ajeno -> 404');
        esperar(await request('POST', todo, { cliente: cl, clientesAdicionales: [cl], caso: caso4 }, a.token), 400, 'cliente adicional igual al principal -> 400');
        ok(sql(`SELECT count(*) FROM casos WHERE id = '${adm4}' AND estado = 'admision'`)?.[0]?.[0] === '1', 'los rechazos no confirmaron nada');
        r = await request('POST', todo, {
          cliente: cl,
          clientesAdicionales: [{ nuevo: { nombreCompleto: 'ZZ-CHECK Todo Segundo' } }],
          caso: caso4,
          cita: { fecha, hora: '10:00', descripcion: 'ZZ-CHECK cita' },
        }, a.token);
        esperar(r, 201, 'A confirma todo: cliente, adicional, caso y cita');
        const d = r.data || {};
        ok(claves(d) === 'caso,cita,clientes', `claves de confirmar-todo (${claves(d)})`);
        ok(Array.isArray(d.clientes) && d.clientes.length === 2 && d.clientes.filter((x) => x.principal).length === 1 && d.clientes.every((x) => x.nuevo === true && claves(x) === 'id,nombreCompleto,nuevo,principal'), 'dos clientes nuevos, uno principal');
        for (const c of d.clientes || []) creados.clientes.push(c.id);
        ok(!!d.cita && claves(d.cita) === 'fecha,hora,id' && d.cita.fecha === fecha && d.cita.hora === '10:00', 'cita creada con fecha y hora');
        ok(!!d.caso && /^CASO-\d{4}-\d{4}$/.test(d.caso.codigoCaso), 'el caso recibe su código');
        if (d.cita && d.caso) {
          ok(sql(`SELECT caso_id FROM citas WHERE id = '${d.cita.id}'`)?.[0]?.[0] === d.caso.id, 'la cita queda vinculada al caso (citas.caso_id)');
          r = await request('GET', `/citas/${d.cita.id}`, null, a.token);
          ok(r.status === 200 && r.data.casoId === d.caso.id, 'GET /citas/:id devuelve casoId');
          casosAuditados.push(d.caso.id);
        }
        admisiones.splice(admisiones.findIndex((x) => x.id === adm4), 1);
        // Choque de horario: nada se crea y la admisión sigue pendiente.
        r = await crearAdmision(a.token, {});
        const adm5 = r.data && r.data.id;
        if (adm5) {
          r = await request('POST', `/admisiones/${adm5}/confirmar-todo`, { cliente: { nuevo: { nombreCompleto: 'ZZ-CHECK Choque' } }, caso: caso4, cita: { fecha, hora: '10:00' } }, a.token);
          ok(r.status === 409 && r.data && r.data.codigo === 'cita_no_disponible', `choque de horario -> 409 cita_no_disponible (${r.status})`);
          ok(sql(`SELECT count(*) FROM casos WHERE id = '${adm5}' AND estado = 'admision'`)?.[0]?.[0] === '1', 'tras el choque la admisión sigue pendiente');
          ok(sql(`SELECT count(*) FROM clientes WHERE nombre_completo = 'ZZ-CHECK Choque'`)?.[0]?.[0] === '0', 'tras el choque no se creó ningún cliente');
        }
      } else {
        ok(false, 'hay un área y un tipo de caso activos para probar confirmar-todo');
      }
    }


    console.log('\n--- Admisión paso a paso: analizar el documento ---');
    // Admisión con un documento anonimizado y revisado (como en el flujo real del Agente).
    const admisionConDocumento = async (token, nombre, revisar = true) => {
      const ra = await crearAdmision(token, {});
      const id = ra.data && ra.data.id;
      if (!id) return null;
      const rs = await subirArchivo(`/casos/${id}/documentos`, { nombre, tipo: 'text/plain', contenido: Buffer.from(TEXTO, 'utf8') }, {}, token);
      const docId = rs.data && rs.data.id;
      if (!docId) return null;
      if (revisar) {
        const url = `/casos/${id}/documentos/${docId}/anonimizacion`;
        await request('POST', url, null, token);
        const v = await request('POST', url, null, token);
        await request('POST', `${url}/revisar`, { version: v.data && v.data.version }, token);
      }
      return { id, doc: docId };
    };
    const esperarAnalisisAdm = async (id, analisisId, token, maxMs = 60000) => {
      const limite = Date.now() + maxMs;
      let v = null;
      while (Date.now() < limite) {
        const g = await request('GET', `/casos/${id}/analisis/${analisisId}`, null, token);
        v = g.data;
        if (v && v.estado !== 'en_curso') return v;
        await dormir(500);
      }
      return v;
    };
    const sinRevisar = await admisionConDocumento(a.token, 'sin-revisar.txt', false);
    if (sinRevisar) {
      r = await request('POST', `/casos/${sinRevisar.id}/documentos/${sinRevisar.doc}/analisis`, null, a.token);
      ok(r.status === 422 && r.data && r.data.codigo === 'documento_no_revisado', `un documento sin revisar no se analiza (${r.status} ${r.data && r.data.codigo})`);
    }
    const an1 = await admisionConDocumento(a.token, 'analizar.txt');
    if (an1) {
      const rutaAn = `/casos/${an1.id}/documentos/${an1.doc}/analisis`;
      esperar(await request('POST', rutaAn, null, b.token), 404, 'B no analiza el documento de la admisión de A');
      esperar(await request('POST', rutaAn, null, null), 401, 'sin token');
      r = await request('POST', rutaAn, {}, a.token);
      esperar(r, 202, 'A analiza el documento de su admisión');
      const idAn = r.data && r.data.id;
      ok(!!r.data && r.data.proponerRespuesta === false, 'en una admisión nunca se propone respuesta (aunque el valor por defecto sea true)');
      if (idAn) {
        esperar(await request('GET', `/casos/${an1.id}/analisis/${idAn}`, null, b.token), 404, 'B no ve el análisis de la admisión de A');
        const fin = await esperarAnalisisAdm(an1.id, idAn, a.token);
        ok(!!fin && fin.estado === 'completado' && fin.errorCodigo === null, `el análisis termina completado (${fin && fin.estado} ${fin && fin.errorCodigo})`);
        ok(!!fin && !!fin.resultado && fin.resultado.tipoDocumento === 'demanda', 'el resultado identifica el documento (tipo demanda)');
        ok(!!fin && !!fin.resultado && fin.resultado.normasCitadas.every((n) => typeof n.norma === 'string' && typeof n.articulo === 'string'), 'normasCitadas con norma y artículo');
        ok(!!fin && !!fin.resultado && fin.resultado.normasCitadas.some((n) => typeof n.explicacion === 'string' && n.explicacion.length > 0), 'el analista v2 explica el artículo (campo explicacion)');
        ok(!!fin && fin.respuestaCodigo === null && fin.borradorId === null && fin.progreso.flujo === null && fin.progreso.etapa === 'terminado', 'sin flujo de redacción ni borrador');
        ok(!!fin && contieneReal(JSON.stringify(fin.advertencias)).length === 0, 'las advertencias no llevan datos reales');
        r = await request('GET', `/casos/${an1.id}/documentos/${an1.doc}/analisis`, null, a.token);
        ok(r.status === 200 && r.data.length === 1 && r.data[0].id === idAn, 'GET lista de análisis del documento de la admisión');
        const tAn = sql(`SELECT prompt_version, creado_por_usuario_id = '${a.usuarioId}' FROM ia_tareas WHERE caso_id = '${an1.id}' AND agente = 'analista'`);
        ok(!!tAn && tAn.length === 1 && tAn[0][0] === 'v2' && tAn[0][1] === 't', 'la tarea del analista usó el prompt v2 y quedó a nombre de A');
        const resTarea = sql(`SELECT resultado::text FROM ia_tareas WHERE caso_id = '${an1.id}' AND agente = 'analista'`);
        ok(!!resTarea && contieneReal(resTarea.join(' ')).length === 0, 'ia_tareas.resultado del analista sin datos reales');
      }
      // Las revisiones críticas siguen excluyendo las admisiones.
      esperar(await request('POST', `/casos/${an1.id}/revisiones`, { documentoId: an1.doc }, a.token), 404, 'las revisiones siguen dando 404 en una admisión');
      // La propuesta de la admisión no depende del análisis del documento.
      esperar(await request('GET', `/admisiones/${an1.id}/propuesta`, null, a.token), 409, 'sin tarea admision la propuesta sigue dando 409');
    }

    console.log('\n--- Admisión paso a paso: cliente existente y caso existente ---');
    const pasosOk = async (id, cuerpo, token) => request('POST', `/admisiones/${id}/confirmar-pasos`, cuerpo, token);
    const clienteE = await nuevoCliente(a.token, { nombreCompleto: 'ZZ-CHECK Pasos Existente', telefono: '70011122' });
    const clienteB = await nuevoCliente(b.token, { nombreCompleto: 'ZZ-CHECK Pasos de B', telefono: '70033344' });
    const otroDeA = await nuevoCliente(a.token, { nombreCompleto: 'ZZ-CHECK Pasos Otro Cliente De A', telefono: '70055566' });
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso destino', clienteId: clienteE }, a.token);
    const casoDestino = r.data && r.data.id;
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso de B', clienteId: clienteB }, b.token);
    const casoDeB = r.data && r.data.id;
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso de otro cliente de A', clienteId: otroDeA }, a.token);
    const casoOtroCliente = r.data && r.data.id;
    for (const c of [casoDestino, casoDeB, casoOtroCliente]) if (c) { casosAuditados.push(c); carpetas.push(c); }
    const ex = await admisionConDocumento(a.token, 'paso-existente.txt');
    if (ex && casoDestino && casoDeB && casoOtroCliente && clienteE && clienteB) {
      // Validación del cuerpo y de la propiedad: nada de esto consume la admisión.
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE } }, null), 401, 'confirmar-pasos sin token');
      esperar(await pasosOk(ex.id, {}, a.token), 400, 'cuerpo vacío');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'otro' } }, a.token), 400, 'modo de cliente inválido');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente' } }, a.token), 400, 'cliente existente sin clienteId');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: 'no-uuid' } }, a.token), 400, 'clienteId no UUID');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'nuevo' } }, a.token), 400, 'cliente nuevo sin datos');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'nuevo', datos: { nombreCompleto: '' } } }, a.token), 400, 'cliente nuevo sin nombre');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE, datos: { nombreCompleto: 'X' } } }, a.token), 400, 'cliente existente con datos de cliente nuevo');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente' } }, a.token), 400, 'caso existente sin casoId');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'nuevo' } }, a.token), 400, 'caso nuevo sin datos');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'omitir', casoId: casoDestino } }, a.token), 400, 'omitir con casoId');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoDestino }, extra: 1 }, a.token), 400, 'campo desconocido');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'nuevo', datos: { nombreCompleto: 'ZZ-CHECK Nuevo con caso existente' } }, caso: { modo: 'existente', casoId: casoDestino } }, a.token), 400, 'caso existente con un cliente nuevo');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoDestino } }, b.token), 404, 'B no confirma la admisión de A');
      esperar(await pasosOk(ID_FALSO, { cliente: { modo: 'existente', clienteId: clienteE } }, a.token), 404, 'admisión inexistente');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteB } }, a.token), 404, 'cliente de B -> 404');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoDeB } }, a.token), 404, 'caso ajeno (de B) -> 404');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: ID_FALSO } }, a.token), 404, 'caso inexistente -> 404');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: ex.id } }, a.token), 404, 'la propia admisión no es un caso destino -> 404');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoOtroCliente } }, a.token), 400, 'caso de otro cliente del mismo abogado -> 400');
      // El admin no puede mezclar a A con B: un cliente o un caso de otro abogado se rechaza.
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteB } }, admin), 400, 'admin: cliente de B en la admisión de A -> 400');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteB }, caso: { modo: 'existente', casoId: casoDeB } }, admin), 400, 'admin: cliente y caso de B en la admisión de A -> 400');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoDeB } }, admin), 404, 'admin: cliente de A y caso de B -> 404');
      // Un caso cerrado no recibe documentos.
      r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso cerrado destino', clienteId: clienteE }, a.token);
      const casoCerradoDest = r.data && r.data.id;
      if (casoCerradoDest) {
        casosAuditados.push(casoCerradoDest);
        esperar(await request('PATCH', `/casos/${casoCerradoDest}/estado`, { estado: 'cerrado' }, a.token), 200, 'A cierra un caso');
        r = await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoCerradoDest } }, a.token);
        ok(r.status === 400 && /cerrado|archivado/i.test(String(r.data && r.data.message)), `caso cerrado como destino -> 400 con mensaje claro (${r.status})`);
      }
      r = await request('GET', `/admisiones/${ex.id}`, null, a.token);
      ok(r.status === 200 && r.data.documentos.length === 1, 'tras los rechazos la admisión sigue intacta');
      ok(sql(`SELECT count(*) FROM caso_documentos WHERE caso_id = '${casoDestino}'`)?.[0]?.[0] === '0', 'y el caso destino no recibió documentos');
      // El vínculo del chat con la admisión: pendiente -> confirmada.
      r = await request('POST', '/agente/conversaciones', {}, a.token);
      const conv = r.data && r.data.id;
      if (conv) {
        r = await request('POST', `/agente/conversaciones/${conv}/vinculos`, { tipo: 'admision', referenciaId: ex.id }, a.token);
        esperar(r, 201, 'A vincula la admisión pendiente en el chat');
        ok(!!r.data && !!r.data.referencia && r.data.referencia.estado === 'pendiente', 'el vínculo de la admisión pendiente dice «pendiente»');
      }
      const antesDoc = sql(`SELECT ruta_archivo FROM caso_documentos WHERE id = '${ex.doc}'`)?.[0];
      r = await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoDestino } }, a.token);
      esperar(r, 201, 'A agrega los documentos de la admisión a un caso existente de su cliente');
      const d = r.data || {};
      ok(claves(d) === 'admision,caso,cita,cliente,documentosDescartados,documentosMovidos', `claves de confirmar-pasos (${claves(d)})`);
      ok(d.admision === 'confirmada' && d.cita === null && d.documentosMovidos === 1 && d.documentosDescartados === 0, 'confirmada, sin cita, 1 documento movido');
      ok(!!d.cliente && claves(d.cliente) === 'id,nombreCompleto,nuevo' && d.cliente.id === clienteE && d.cliente.nuevo === false, 'el cliente es el existente');
      ok(!!d.caso && claves(d.caso) === 'codigoCaso,estado,id,nuevo,titulo' && d.caso.id === casoDestino && d.caso.nuevo === false, 'el caso es el existente');
      r = await request('GET', `/casos/${casoDestino}`, null, a.token);
      ok(r.status === 200 && r.data.documentos.some((x) => x.id === ex.doc), 'el documento ahora está en el caso destino');
      ok(r.status === 200 && r.data.actuaciones.some((x) => x.titulo === 'Documentos agregados desde una admisión' && contieneReal(x.descripcion).length === 0), 'actuación sin datos personales en el caso destino');
      esperar(await request('GET', `/admisiones/${ex.id}`, null, a.token), 404, 'la admisión ya no existe');
      ok(sql(`SELECT count(*) FROM casos WHERE id = '${ex.id}'`)?.[0]?.[0] === '0', 'la fila de la admisión se eliminó');
      const doc2 = sql(`SELECT caso_id, ruta_archivo FROM caso_documentos WHERE id = '${ex.doc}'`)?.[0];
      ok(!!doc2 && doc2[0] === casoDestino && doc2[1].startsWith(`${casoDestino}/`) && !!antesDoc && doc2[1].split('/')[1] === antesDoc[0].split('/')[1], 'caso_id y ruta del documento apuntan al caso destino');
      ok(!!doc2 && fs.existsSync(path.join(DIR_DOCUMENTOS, doc2[1])), 'el archivo se copió a la carpeta del caso destino');
      ok(!fs.existsSync(path.join(DIR_DOCUMENTOS, ex.id)), 'la carpeta de la admisión se borró');
      ok(sql(`SELECT count(*) FROM auditoria_documentos WHERE accion = 'mover' AND documento_id = '${ex.doc}' AND caso_id = '${casoDestino}' AND usuario_id = '${a.usuarioId}'`)?.[0]?.[0] === '1', 'auditoría de documentos: acción mover (documento, caso destino, usuario)');
      ok(sql(`SELECT error_anonimizacion IS NULL FROM caso_documentos WHERE id = '${ex.doc}'`)?.[0]?.[0] === 't', 'el documento movido no queda con error de anonimización');
      // La anonimización vieja (mapa de la admisión) se descartó y se relanzó la automática en el caso destino.
      let estadoAnon = 'sin_anonimizar';
      for (let i = 0; i < 40 && estadoAnon === 'sin_anonimizar'; i++) {
        const gd = await request('GET', `/casos/${casoDestino}/documentos`, null, a.token);
        const dd = Array.isArray(gd.data) ? gd.data.find((x) => x.id === ex.doc) : null;
        estadoAnon = dd ? dd.estadoAnonimizacion : 'no_encontrado';
        if (estadoAnon === 'sin_anonimizar') await dormir(500);
      }
      ok(['borrador', 'revisado', 'anonimizando'].includes(estadoAnon), `tras moverse, el documento se anonimiza solo (no queda «sin anonimizar»): ${estadoAnon}`);
      ok(sql(`SELECT count(*) FROM anonimizaciones WHERE documento_id = '${ex.doc}'`)?.[0]?.[0] === '1', 'la anonimización nueva es del caso destino (una sola fila)');
      esperar(await pasosOk(ex.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoDestino } }, a.token), 404, 'repetir la llamada da 404 (la admisión ya se consumió)');
      const audP = sql(`SELECT resultado FROM ia_auditoria WHERE caso_id = '${ex.id}' AND resultado = 'confirmar_pasos'`);
      ok(!!audP && audP.length === 1, 'auditoría: confirmar_pasos');
      casosAuditados.push(ex.id);
      admisiones.splice(admisiones.findIndex((x) => x.id === ex.id), 1);
      if (conv) {
        r = await request('GET', `/agente/conversaciones/${conv}`, null, a.token);
        const acc = r.data && r.data.mensajes.find((m) => m.rol === 'accion');
        ok(!!acc && acc.referencia.estado === 'confirmada', `el vínculo del chat pasa a «confirmada» (${acc && acc.referencia.estado})`);
      }
      // Un archivo repetido en el caso destino no se duplica (el índice único caso+hash lo impediría): se descarta.
      const rep = await admisionConDocumento(a.token, 'repetido.txt');
      if (rep) {
        r = await pasosOk(rep.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoDestino } }, a.token);
        ok(r.status === 201 && r.data.documentosMovidos === 0 && r.data.documentosDescartados === 1, `documento ya presente en el caso: se descarta (${r.status} mov ${r.data && r.data.documentosMovidos} desc ${r.data && r.data.documentosDescartados})`);
        admisiones.splice(admisiones.findIndex((x) => x.id === rep.id), 1);
        casosAuditados.push(rep.id);
      }
    } else {
      ok(false, 'se pudieron preparar la admisión, los clientes y los casos de la prueba paso a paso');
    }

    console.log('\n--- Admisión paso a paso: cliente nuevo sin caso ---');
    const sc = await admisionConDocumento(a.token, 'sin-caso.txt');
    if (sc) {
      r = await request('POST', '/agente/conversaciones', {}, a.token);
      const conv2 = r.data && r.data.id;
      if (conv2) await request('POST', `/agente/conversaciones/${conv2}/vinculos`, { tipo: 'admision', referenciaId: sc.id }, a.token);
      r = await pasosOk(sc.id, { cliente: { modo: 'nuevo', datos: { nombreCompleto: 'ZZ-CHECK Pasos Cliente Nuevo', telefono: '70077788', email: 'zz.pasos.nuevo@example.com' } } }, a.token);
      esperar(r, 201, 'A crea solo el cliente (caso omitido por defecto)');
      const s = r.data || {};
      if (s.cliente) creados.clientes.push(s.cliente.id);
      ok(s.admision === 'cerrada' && s.caso === null && s.cita === null && !!s.cliente && s.cliente.nuevo === true, 'admisión cerrada, sin caso ni cita, cliente nuevo');
      ok(s.documentosMovidos === 0 && s.documentosDescartados === 1, 'el documento de la admisión se descartó (no hay caso al que pasarlo)');
      esperar(await request('GET', `/admisiones/${sc.id}`, null, a.token), 404, 'la admisión ya no existe');
      ok(!fs.existsSync(path.join(DIR_DOCUMENTOS, sc.id)), 'los archivos de la admisión se borraron');
      ok(sql(`SELECT count(*) FROM auditoria_documentos WHERE accion = 'eliminar' AND documento_id = '${sc.doc}' AND caso_id = '${sc.id}'`)?.[0]?.[0] === '1', 'auditoría de documentos: eliminar por cada documento descartado');
      ok(sql(`SELECT count(*) FROM casos WHERE id = '${sc.id}'`)?.[0]?.[0] === '0' && sql(`SELECT count(*) FROM caso_documentos WHERE caso_id = '${sc.id}'`)?.[0]?.[0] === '0', 'sin caso ni documentos en la base');
      r = s.cliente ? await request('GET', `/clientes/${s.cliente.id}`, null, a.token) : { status: 0 };
      ok(r.status === 200 && r.data.abogadoId === a.id, 'el cliente nuevo quedó a nombre del abogado de la admisión');
      esperar(s.cliente ? await request('GET', `/clientes/${s.cliente.id}`, null, b.token) : { status: 0 }, 404, 'B no ve el cliente nuevo de A');
      if (conv2) {
        r = await request('GET', `/agente/conversaciones/${conv2}`, null, a.token);
        const acc = r.data && r.data.mensajes.find((m) => m.rol === 'accion');
        ok(!!acc && acc.referencia.estado === 'cerrada', `el vínculo del chat pasa a «cerrada» (${acc && acc.referencia.estado})`);
      }
      ok(sql(`SELECT count(*) FROM ia_auditoria WHERE caso_id = '${sc.id}' AND resultado = 'cerrar_admision'`)?.[0]?.[0] === '1', 'auditoría: cerrar_admision');
      casosAuditados.push(sc.id);
      admisiones.splice(admisiones.findIndex((x) => x.id === sc.id), 1);
    }

    console.log('\n--- Admisión paso a paso: caso nuevo y cita opcional ---');
    {
      const areas = await request('GET', '/areas-derecho', null, admin);
      const area = Array.isArray(areas.data) ? areas.data.find((x) => x.activo !== false) : null;
      const tipos = area ? await request('GET', `/tipos-caso?areaDerechoId=${area.id}`, null, admin) : null;
      const tipo = tipos && Array.isArray(tipos.data) ? tipos.data.find((x) => x.activo !== false) : null;
      const diaHabil = (desde) => {
        const d = new Date(Date.now() + desde * 86400000);
        while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
        return d.toISOString().slice(0, 10);
      };
      const fechaCita = diaHabil(23);
      const nu = await admisionConDocumento(a.token, 'caso-nuevo.txt');
      if (nu && area && tipo) {
        const casoNuevo = { modo: 'nuevo', datos: { titulo: 'ZZ-CHECK pasos caso nuevo', areaDerechoId: area.id, tipoCasoId: tipo.id, prioridad: 'alta' } };
        const clNuevo = { modo: 'nuevo', datos: { nombreCompleto: 'ZZ-CHECK Pasos Caso Nuevo' } };
        // Rechazos que no dejan nada creado.
        esperar(await pasosOk(nu.id, { cliente: clNuevo, caso: casoNuevo, cita: { datos: { fecha: 'mañana', hora: '10:00' } } }, a.token), 400, 'cita con fecha inválida');
        esperar(await pasosOk(nu.id, { cliente: clNuevo, caso: casoNuevo, cita: { datos: { fecha: '2027-02-31', hora: '10:00' } } }, a.token), 400, 'cita el 31 de febrero');
        esperar(await pasosOk(nu.id, { cliente: clNuevo, caso: casoNuevo, cita: {} }, a.token), 400, 'cita sin datos');
        esperar(await pasosOk(nu.id, { cliente: clNuevo, caso: casoNuevo, cita: { datos: { fecha: fechaCita, hora: '10:00', areaDerechoId: area.id } } }, a.token), 400, 'cita con área sin tipo');
        esperar(await pasosOk(nu.id, { cliente: clNuevo, caso: { modo: 'nuevo', datos: { titulo: 'x', areaDerechoId: ID_FALSO } } }, a.token), 400, 'área de derecho inexistente');
        esperar(await pasosOk(nu.id, { cliente: clNuevo, caso: { modo: 'omitir' }, cita: { datos: { fecha: fechaCita, hora: '10:00' } } }, a.token), 400, 'cita sin caso y sin área ni tipo -> 400');
        ok(sql(`SELECT count(*) FROM clientes WHERE nombre_completo = 'ZZ-CHECK Pasos Caso Nuevo'`)?.[0]?.[0] === '0', 'los rechazos no dejaron clientes');
        ok(sql(`SELECT count(*) FROM casos WHERE id = '${nu.id}' AND estado = 'admision'`)?.[0]?.[0] === '1', 'ni consumieron la admisión');
        r = await pasosOk(nu.id, { cliente: clNuevo, caso: casoNuevo, cita: { datos: { fecha: fechaCita, hora: '11:00', descripcion: 'ZZ-CHECK cita pasos' } } }, a.token);
        esperar(r, 201, 'A confirma cliente nuevo + caso nuevo + cita');
        const n = r.data || {};
        if (n.cliente) creados.clientes.push(n.cliente.id);
        ok(n.admision === 'confirmada' && !!n.caso && n.caso.nuevo === true && n.caso.id === nu.id && /^CASO-\d{4}-\d{4}$/.test(n.caso.codigoCaso) && n.caso.estado === 'en_evaluacion', 'el caso nuevo es la misma fila de la admisión, con código definitivo');
        ok(!!n.cita && claves(n.cita) === 'fecha,hora,id' && n.cita.fecha === fechaCita && n.cita.hora === '11:00', 'la cita se creó');
        ok(n.documentosMovidos === 0 && n.documentosDescartados === 0, 'los documentos siguen en el caso nuevo');
        ok(!!n.cita && sql(`SELECT caso_id FROM citas WHERE id = '${n.cita.id}'`)?.[0]?.[0] === nu.id, 'la cita queda ligada al caso nuevo');
        r = await request('GET', `/casos/${nu.id}`, null, a.token);
        ok(r.status === 200 && r.data.documentos.some((x) => x.id === nu.doc) && r.data.prioridad === 'alta', 'GET /casos/:id: documento y prioridad');
        ok(sql(`SELECT count(*) FROM anonimizaciones WHERE documento_id = '${nu.doc}'`)?.[0]?.[0] === '1', 'la anonimización del documento se conserva en un caso nuevo (es el mismo caso)');
        casosAuditados.push(nu.id);
        carpetas.push(nu.id);
        admisiones.splice(admisiones.findIndex((x) => x.id === nu.id), 1);
        // Cliente existente + caso omitido + cita con área y tipo propios (sin caso): la cita queda sin caso.
        const ci = clienteE ? await admisionConDocumento(a.token, 'solo-cita.txt') : null;
        if (ci) {
          r = await pasosOk(ci.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'omitir' }, cita: { datos: { fecha: diaHabil(24), hora: '09:30', areaDerechoId: area.id, tipoCasoId: tipo.id } } }, a.token);
          esperar(r, 201, 'cliente existente + cita sin caso (área y tipo en la cita)');
          ok(!!r.data && !!r.data.cita && r.data.caso === null && r.data.admision === 'cerrada' && r.data.cliente.nuevo === false, 'cita creada, sin caso, admisión cerrada');
          ok(!!r.data && !!r.data.cita && sql(`SELECT caso_id IS NULL, cliente_id = '${clienteE}' FROM citas WHERE id = '${r.data.cita.id}'`)?.[0]?.join() === 't,t', 'la cita no tiene caso y es del cliente elegido');
          admisiones.splice(admisiones.findIndex((x) => x.id === ci.id), 1);
          casosAuditados.push(ci.id);
        }
        // Choque de horario: nada se crea y la admisión sigue pendiente.
        const ch = await admisionConDocumento(a.token, 'choque.txt');
        if (ch) {
          r = await pasosOk(ch.id, { cliente: { modo: 'nuevo', datos: { nombreCompleto: 'ZZ-CHECK Pasos Choque' } }, caso: { modo: 'omitir' }, cita: { datos: { fecha: fechaCita, hora: '11:00', areaDerechoId: area.id, tipoCasoId: tipo.id } } }, a.token);
          ok(r.status === 409 && r.data && r.data.codigo === 'cita_no_disponible', `choque de horario -> 409 cita_no_disponible (${r.status})`);
          ok(sql(`SELECT count(*) FROM casos WHERE id = '${ch.id}' AND estado = 'admision'`)?.[0]?.[0] === '1', 'tras el choque la admisión sigue pendiente');
          ok(sql(`SELECT count(*) FROM clientes WHERE nombre_completo = 'ZZ-CHECK Pasos Choque'`)?.[0]?.[0] === '0', 'tras el choque no se creó ningún cliente');
          ok(fs.existsSync(path.join(DIR_DOCUMENTOS, ch.id)), 'ni se borraron los archivos de la admisión');
        }
        // Caso existente y cita que choca: el traspaso de documentos se deshace (y las copias de archivo se borran).
        const ch2 = casoDestino ? await admisionConDocumento(a.token, 'choque-existente.txt') : null;
        if (ch2) {
          const carpetaDestino = path.join(DIR_DOCUMENTOS, casoDestino);
          const antesArchivos = fs.existsSync(carpetaDestino) ? fs.readdirSync(carpetaDestino).length : 0;
          r = await pasosOk(ch2.id, { cliente: { modo: 'existente', clienteId: clienteE }, caso: { modo: 'existente', casoId: casoDestino }, cita: { datos: { fecha: fechaCita, hora: '11:00', areaDerechoId: area.id, tipoCasoId: tipo.id } } }, a.token);
          ok(r.status === 409 && r.data && r.data.codigo === 'cita_no_disponible', `caso existente + cita que choca -> 409 (${r.status})`);
          ok(sql(`SELECT count(*) FROM caso_documentos WHERE id = '${ch2.doc}' AND caso_id = '${ch2.id}'`)?.[0]?.[0] === '1', 'el documento sigue en la admisión (transacción deshecha)');
          ok((fs.existsSync(carpetaDestino) ? fs.readdirSync(carpetaDestino).length : 0) === antesArchivos, 'las copias de archivo de la transacción fallida se borraron');
        }
      } else {
        ok(false, 'hay un área, un tipo de caso y una admisión para probar caso nuevo y cita');
      }
    }

    console.log('\n--- Descartar una admisión analizada ---');
    if (an1) {
      esperar(await request('DELETE', `/admisiones/${an1.id}`, null, b.token), 404, 'B no descarta la admisión analizada de A');
      esperar(await request('DELETE', `/admisiones/${an1.id}`, null, a.token), 200, 'A descarta la admisión analizada (el abogado «solo probaba»)');
      ok(sql(`SELECT count(*) FROM ia_analisis WHERE caso_id = '${an1.id}'`)?.[0]?.[0] === '0' && sql(`SELECT count(*) FROM ia_tareas WHERE caso_id = '${an1.id}'`)?.[0]?.[0] === '0', 'se borraron sus análisis y tareas');
      ok(!fs.existsSync(path.join(DIR_DOCUMENTOS, an1.id)), 'y sus archivos');
      admisiones.splice(admisiones.findIndex((x) => x.id === an1.id), 1);
    }

    console.log('\n--- Descartar ---');
    r = await crearAdmision(a.token, {});
    const adm3 = r.data && r.data.id;
    if (adm3) {
      const s = await subirArchivo(`/casos/${adm3}/documentos`, { nombre: 'borrar.txt', tipo: 'text/plain', contenido: Buffer.from(TEXTO_BORRADOR) }, {}, a.token);
      esperar(s, 201, 'A sube un documento a otra admisión');
      ok(fs.existsSync(path.join(DIR_DOCUMENTOS, adm3)), 'el archivo está en disco');
      esperar(await request('DELETE', `/admisiones/${adm3}`, null, b.token), 404, 'B no puede descartarla');
      ok(fs.existsSync(path.join(DIR_DOCUMENTOS, adm3)), 'tras el intento de B el archivo sigue en disco');
      r = await request('DELETE', `/admisiones/${adm3}`, null, a.token);
      esperar(r, 200, 'A descarta su admisión');
      ok(!fs.existsSync(path.join(DIR_DOCUMENTOS, adm3)), 'descartar borra los archivos del disco');
      ok(sql(`SELECT count(*) FROM casos WHERE id = '${adm3}'`)?.[0]?.[0] === '0', 'descartar borra el caso');
      ok(sql(`SELECT count(*) FROM caso_documentos WHERE caso_id = '${adm3}'`)?.[0]?.[0] === '0', 'descartar borra los documentos');
      esperar(await request('GET', `/admisiones/${adm3}`, null, a.token), 404, 'ya no existe');
      admisiones.splice(admisiones.findIndex((x) => x.id === adm3), 1);
    }
  } finally {
    // Se descartan las admisiones que quedan (impiden borrar al abogado) y se limpian archivos y auditoría.
    for (const x of admisiones) await request('DELETE', `/admisiones/${x.id}`, null, admin);
    const ids = [...new Set(casosAuditados)].filter(Boolean);
    if (ids.length > 0) sql(`DELETE FROM ia_auditoria WHERE caso_id IN (${ids.map((i) => `'${i}'`).join(',')})`);
    if (ids.length > 0) sql(`DELETE FROM auditoria_documentos WHERE caso_id IN (${ids.map((i) => `'${i}'`).join(',')})`);
    // Los casos confirmados se borran con sus clientes (en `limpiar`), que también borra sus carpetas.
    for (const c of carpetas) {
      const dir = path.join(DIR_DOCUMENTOS, c);
      const existe = sql(`SELECT 1 FROM casos WHERE id = '${c}'`);
      if (fs.existsSync(dir) && existe && existe.length === 0) fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
