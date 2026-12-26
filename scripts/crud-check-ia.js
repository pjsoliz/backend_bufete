/**
 * scripts/crud-check-ia.js
 * Verifica la infraestructura de IA (Fase 5) con el proveedor FALSO: tarea completa, aislamiento entre abogados (404),
 * los tres bloqueos de la guardia (y que también se vuelve a ejecutar al procesar), fallo, salida inválida y tiempo
 * agotado simulados, tope diario, auditoría sin contenido, resultado guardado SIN datos reales y rehidratado en la
 * respuesta del dueño, y que el cuerpo del 422 conserve `codigo`, `documentoId` y `riesgos`. Revisión de seguridad:
 * seudónimo inventado (no se rehidrata y da `advertencias`), 429 (3 tareas activas), 413 (texto > 200 000), escáner
 * residual estricto, `Cache-Control: no-store`, auditoría `ver_resultado_ia` (una vez por tarea y usuario), ids en
 * mayúsculas duplicados, `prompt_no_disponible` y unidades del validador, la rehidratación y el delimitado.
 * Todos los datos son inventados; crea registros "ZZ-CHECK ..." y los elimina al terminar (también filas de ia_auditoria).
 *
 * Requisitos: migraciones 005_ia.sql y 007_ia_ajustes.sql aplicadas, `npm run build` hecho (las unidades usan dist/),
 * ANONIMIZACION_CLAVE en el servidor, IA_PROVEEDOR=falso y NODE_ENV=development o test (o IA_PERMITIR_ESCENARIOS=true)
 * para la cabecera x-ia-escenario. La parte de base de datos usa `docker exec bufete-postgres psql`.
 * Uso: node scripts/crud-check-ia.js [--sin-lento]
 *   El escenario «lento» tarda (IA_REINTENTOS + 1) x IA_TIEMPO_MAX_MS (por defecto unos 3 minutos): se lanza al
 *   principio y se comprueba al final. --sin-lento lo omite.
 * Códigos de salida: 0 todo bien, 1 fallos, 2 el servidor no tiene ANONIMIZACION_CLAVE.
 */
const { execFileSync } = require('child_process');
// El mismo límite que usa el servidor (IA_TAREAS_POR_USUARIO).
const POR_USUARIO = Number(process.env.IA_TAREAS_POR_USUARIO) || 5;
const { request, subirArchivo, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const SIN_LENTO = process.argv.includes('--sin-lento');
const PG_CONTENEDOR = process.env.PG_CONTENEDOR || 'bufete-postgres';
const PG_BASE = process.env.DB_DATABASE || 'bufete_genesis';
const PG_USUARIO = process.env.DB_USERNAME || 'postgres';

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

const NOMBRE_CLIENTE = 'ZZ-CHECK Eufemia Cusimamani Yapura';
const TEXTO_OK =
  'Demanda de asistencia familiar. La señora Eufemia Cusimamani Yapura, con C.I. 6543210 LP, con domicilio en Calle Las Retamas Nº 88, zona Calacoto, teléfono 72223344, demanda al señor Ramiro Alcázar Torrico por la pensión del menor Joaquín Alcázar Cusimamani. El 12 de marzo de 2021 se separaron los esposos. Se pide una pensión mensual para el menor.\n';
const TEXTO_RIESGO =
  'Memorial de seguimiento. El informe del perito Hermenegildo Tapiquén consta en autos. No se agregó otro dato.\n';
const TEXTO_PENDIENTE = 'Memorial breve. Se solicita audiencia de conciliación.\n';
const VALORES_REALES = ['eufemia', 'cusimamani', 'ramiro', 'alcázar', 'alcazar', '6543210', '72223344', 'retamas', 'joaquín', 'joaquin', 'calacoto', '12 de marzo'];
const SEUDONIMO = /\[[A-Z_]{1,20}_\d{1,9}(?: \(\d{4}\))?\]/;
const ADVERTENCIA = 'La IA mencionó datos que no estaban en el documento enviado';

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const ID_FALSO = '00000000-0000-4000-8000-000000000000';
const CLAVES_TAREA = 'advertencias,agente,casoId,createdAt,documentoIds,errorCodigo,estado,id,promptVersion,resultado,updatedAt';

async function esperarFinal(base, id, token, maxMs) {
  const limite = Date.now() + maxMs;
  let t = null;
  while (Date.now() < limite) {
    const r = await request('GET', `${base}/${id}`, null, token);
    t = r.data;
    if (t && (t.estado === 'completada' || t.estado === 'fallida')) return t;
    await dormir(500);
  }
  return t;
}

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  let casoId = null;
  const filasFalsas = [];
  try {
    let r = await request('POST', '/clientes', { nombreCompleto: NOMBRE_CLIENTE }, a.token);
    esperar(r, 201, 'A crea un cliente');
    const clienteId = r.data && r.data.id;
    if (!clienteId) return;
    creados.clientes.push(clienteId);
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso IA', clienteId }, a.token);
    esperar(r, 201, 'A crea un caso');
    casoId = r.data && r.data.id;
    if (!casoId) return;
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK otro caso IA', clienteId }, a.token);
    const casoOtro = r.data && r.data.id;
    const base = `/casos/${casoId}/ia/tareas`;
    const baseDoc = `/casos/${casoId}/documentos`;

    const subir = async (nombre, texto) => {
      const s = await subirArchivo(baseDoc, { nombre, tipo: 'text/plain', contenido: Buffer.from(texto, 'utf8') }, {}, a.token);
      esperar(s, 201, `A sube ${nombre}`);
      return s.data && s.data.id;
    };
    const docOk = await subir('ok.txt', TEXTO_OK);
    const docRiesgo = await subir('riesgo.txt', TEXTO_RIESGO);
    const docPendiente = await subir('pendiente.txt', TEXTO_PENDIENTE);
    const docSinAnon = await subir('sin-anonimizar.txt', 'Texto sin anonimizar todavía.\n');
    const docDesact = await subir('desactualizado.txt', 'Documento que cambiará después de revisarlo.\n');
    // La edad de un menor lleva un seudónimo estable entre recálculos: si no, la guardia respondería documento_desactualizado.
    const docEdad = await subir('edades.txt', 'Demanda de asistencia familiar. La menor Lucía Zambrana Cori, de 9 años de edad, vive con su madre. El plazo para apelar es de 8 años según la norma citada.\n');
    // Más de 200 000 caracteres de texto sin datos personales: solo sirve para probar el 413 por tamaño.
    const docGrande = await subir('grande.txt', 'Se solicita audiencia de conciliacion. '.repeat(5400));
    if (![docOk, docRiesgo, docPendiente, docSinAnon, docDesact, docEdad, docGrande].every(Boolean)) return;
    const an = (id) => `${baseDoc}/${id}/anonimizacion`;

    console.log('\n--- Preparación: anonimizar y revisar ---');
    r = await request('POST', an(docOk), null, a.token);
    if (r.status === 503) {
      const error = new Error(`El servidor responde 503 («${r.data && r.data.message}»). Configura ANONIMIZACION_CLAVE y reinicia el backend.`);
      error.codigoSalida = 2;
      throw error;
    }
    for (const id of [docRiesgo, docPendiente, docDesact, docEdad]) {
      esperar(await request('POST', an(id), null, a.token), 201, 'anonimiza un documento');
    }
    // Regenerar un documento puede devolver a borrador a los revisados: se revisa al final, en orden.
    esperar(await request('POST', an(docGrande), null, a.token), 201, 'anonimiza el documento grande');
    for (const id of [docOk, docRiesgo, docDesact, docEdad, docGrande]) {
      const g = await request('POST', an(id), null, a.token);
      esperar(await request('POST', `${an(id)}/revisar`, { version: g.data.version }, a.token), 200, 'revisa un documento');
    }

    console.log('\n--- Escenario lento (se comprueba al final) ---');
    let tareaLenta = null;
    if (!SIN_LENTO) {
      // La cabecera se envía con fetch porque request() no admite cabeceras extra.
      tareaLenta = await postConEscenario(base, { agente: 'resumen', documentoIds: [docOk] }, a.token, 'lento');
      ok(tareaLenta.status === 202, `POST con x-ia-escenario: lento -> 202 (obtenido ${tareaLenta.status})`);
    } else {
      console.log('(omitido por --sin-lento)');
    }

    console.log('\n--- Contrato: validación y alcance ---');
    esperar(await request('POST', base, { agente: 'resumen', documentoIds: [docOk] }, null), 401, 'sin token');
    esperar(await request('POST', base, { agente: 'no_existe', documentoIds: [docOk] }, a.token), 400, 'agente inexistente');
    esperar(await request('POST', base, { agente: 'resumen', documentoIds: [] }, a.token), 400, 'documentoIds vacío');
    esperar(await request('POST', base, { agente: 'resumen', documentoIds: ['no-es-uuid'] }, a.token), 400, 'documentoIds no UUID');
    esperar(await request('POST', base, { agente: 'resumen', documentoIds: [docOk], extra: 1 }, a.token), 400, 'campo desconocido');
    esperar(await request('POST', base, { agente: 'resumen', documentoIds: [ID_FALSO] }, a.token), 404, 'documento inexistente');
    esperar(await request('POST', base, { agente: 'resumen', documentoIds: [docOk, docOk.toUpperCase()] }, a.token), 400, 'el mismo id en mayúsculas y minúsculas se rechaza como duplicado');
    esperar(await request('POST', base, { agente: 'resumen', documentoIds: [docOk] }, b.token), 404, 'B no puede crear tareas en el caso de A');
    esperar(await request('GET', base, null, b.token), 404, 'B no puede listar las tareas del caso de A');
    if (casoOtro) {
      esperar(await request('POST', `/casos/${casoOtro}/ia/tareas`, { agente: 'resumen', documentoIds: [docOk] }, a.token), 404, 'documento de otro caso -> 404');
    }

    console.log('\n--- Guardia de envío (422) ---');
    const bloqueo = async (docId, codigo, etiqueta) => {
      const x = await request('POST', base, { agente: 'resumen', documentoIds: [docId] }, a.token);
      ok(x.status === 422, `${etiqueta} -> 422 (obtenido ${x.status})`);
      const d = x.data || {};
      ok(d.codigo === codigo, `${etiqueta}: codigo = ${codigo} (obtenido ${d.codigo}) — el filtro de excepciones lo deja pasar`);
      ok(d.documentoId === docId, `${etiqueta}: el cuerpo trae documentoId`);
      ok(typeof d.message === 'string' && d.message.length > 0, `${etiqueta}: el cuerpo trae message`);
      return d;
    };
    await bloqueo(docSinAnon, 'documento_no_revisado', 'documento sin anonimizar');
    await bloqueo(docPendiente, 'documento_no_revisado', 'documento en borrador');
    const dr = await bloqueo(docRiesgo, 'riesgo_residual', 'documento con riesgo residual');
    ok(
      Array.isArray(dr.riesgos) && dr.riesgos.length > 0 && dr.riesgos.every((x) => Object.keys(x).sort().join() === 'categoria,fin,inicio' && Number.isInteger(x.inicio) && x.fin > x.inicio),
      'riesgo_residual trae riesgos: arreglo de {categoria, inicio, fin}',
    );
    ok(!JSON.stringify(dr).toLowerCase().includes('hermenegildo'), 'el 422 no contiene el texto del riesgo');
    const cambio = sql(`UPDATE caso_documentos SET texto_extraido = texto_extraido || ' Se agregó una oración nueva.' WHERE id = '${docDesact}' RETURNING id`);
    if (cambio) await bloqueo(docDesact, 'documento_desactualizado', 'documento cambiado tras revisarlo');
    else console.log('⚠️  Sin acceso a la base (docker): no se probó documento_desactualizado.');

    console.log('\n--- Tarea completa (proveedor falso) ---');
    r = await request('POST', base, { agente: 'resumen', documentoIds: [docOk] }, a.token);
    esperar(r, 202, 'POST crea la tarea');
    const creada = r.data || {};
    ok(Object.keys(creada).sort().join() === CLAVES_TAREA, `la tarea tiene exactamente los campos del contrato (${Object.keys(creada).sort().join()})`);
    ok(creada.estado === 'en_cola' && creada.resultado === null && creada.errorCodigo === null && creada.promptVersion === 'v1', 'recién creada: en_cola, sin resultado ni error, promptVersion v1');
    const final = await esperarFinal(base, creada.id, a.token, 30000);
    ok(final && final.estado === 'completada', `la tarea termina completada (${final && final.estado}${final && final.errorCodigo ? ' ' + final.errorCodigo : ''})`);
    const res = (final && final.resultado) || {};
    ok(Array.isArray(res.hechos) && Array.isArray(res.partes) && typeof res.pretension === 'string' && Array.isArray(res.fechasClave), 'resultado: hechos, partes, pretension y fechasClave');
    const texto = JSON.stringify(res);
    ok(texto.includes('Eufemia Cusimamani Yapura') || texto.includes('Ramiro Alcázar Torrico'), 'GET del dueño: el resultado viene REHIDRATADO con nombres reales');
    ok(!SEUDONIMO.test(JSON.stringify(res.partes || [])), 'partes sin seudónimos pendientes tras rehidratar');
    ok(Array.isArray(res.partes) && res.partes.length > 0 && res.partes.every((p) => p.rol && p.nombre), 'partes: {rol, nombre}');
    ok(Array.isArray(final.advertencias) && final.advertencias.length === 0, 'tarea normal: advertencias vacías');
    const enviadosBd = sql(`SELECT array_length(seudonimos_enviados, 1) FROM ia_tareas WHERE id = '${creada.id}'`);
    if (enviadosBd) ok(Number(enviadosBd[0][0]) > 0, 'la tarea guarda los seudónimos enviados (seudonimos_enviados)');

    console.log('\n--- Edad de un menor: la guardia no la ve como cambio ---');
    r = await request('GET', an(docEdad), null, a.token);
    const textoEdad = (r.data && r.data.textoAnonimo) || '';
    ok(!/9 años/.test(textoEdad) && /8 años/.test(textoEdad), 'la edad «9 años» se anonimiza y «plazo de 8 años» se conserva');
    r = await request('POST', base, { agente: 'resumen', documentoIds: [docEdad] }, a.token);
    esperar(r, 202, 'documento con edad de menor: la guardia lo acepta');
    const finalEdad = r.data && (await esperarFinal(base, r.data.id, a.token, 30000));
    ok(finalEdad && finalEdad.estado === 'completada', `la tarea con edades termina completada (${finalEdad && finalEdad.estado}${finalEdad && finalEdad.errorCodigo ? ' ' + finalEdad.errorCodigo : ''})`);

    console.log('\n--- Aislamiento del resultado ---');
    esperar(await request('GET', `${base}/${creada.id}`, null, b.token), 404, 'B no puede ver la tarea de A');
    r = await request('GET', base, null, a.token);
    ok(r.status === 200 && Array.isArray(r.data) && r.data.some((x) => x.id === creada.id), 'A lista sus tareas');
    esperar(await request('GET', `${base}/${ID_FALSO}`, null, a.token), 404, 'tarea inexistente');
    if (casoOtro) esperar(await request('GET', `/casos/${casoOtro}/ia/tareas/${creada.id}`, null, a.token), 404, 'la tarea no se ve desde otro caso');
    const lecturaAdmin = await request('GET', `${base}/${creada.id}`, null, admin);
    ok(lecturaAdmin.status === 200 && JSON.stringify(lecturaAdmin.data.resultado).includes('Eufemia'), 'el admin ve la tarea rehidratada');

    console.log('\n--- Lo guardado sigue anonimizado (consulta a la base) ---');
    const guardado = sql(`SELECT resultado::text FROM ia_tareas WHERE id = '${creada.id}'`);
    if (guardado) {
      const bajo = (guardado[0] ? guardado[0].join(' ') : '').toLowerCase();
      ok(bajo.length > 0 && SEUDONIMO.test(bajo.toUpperCase()), 'ia_tareas.resultado trae seudónimos');
      ok(VALORES_REALES.every((v) => !bajo.includes(v)), 'ia_tareas.resultado NO contiene ningún valor real sembrado');
    } else {
      console.log('⚠️  Sin acceso a la base (docker): no se comprobó ia_tareas.resultado.');
    }

    console.log('\n--- Escenarios simulados (cabecera x-ia-escenario) ---');
    const conEscenario = async (escenario) => {
      const x = await postConEscenario(base, { agente: 'resumen', documentoIds: [docOk] }, a.token, escenario);
      esperar(x, 202, `POST con escenario ${escenario}`);
      return x.data && x.data.id ? esperarFinal(base, x.data.id, a.token, 60000) : null;
    };
    const f1 = await conEscenario('fallo');
    if (f1 && f1.estado === 'completada') {
      console.log('⚠️  El servidor ignoró x-ia-escenario (¿NODE_ENV=production o IA_PROVEEDOR distinto de falso?): escenarios no probados.');
    } else {
      ok(f1 && f1.estado === 'fallida' && f1.errorCodigo === 'error_proveedor', `escenario fallo -> fallida / error_proveedor (${f1 && f1.estado} ${f1 && f1.errorCodigo})`);
      ok(f1 && f1.resultado === null, 'la tarea fallida no trae resultado');
      const f2 = await conEscenario('invalido');
      ok(f2 && f2.estado === 'fallida' && f2.errorCodigo === 'salida_invalida', `escenario invalido -> fallida / salida_invalida (${f2 && f2.estado} ${f2 && f2.errorCodigo})`);
      const f3 = await conEscenario('ok');
      ok(f3 && f3.estado === 'completada', 'escenario ok -> completada');
      const f4 = await conEscenario('inventa');
      ok(f4 && f4.estado === 'completada', 'escenario inventa -> completada');
      const jf4 = JSON.stringify((f4 && f4.resultado) || {});
      ok(jf4.includes('[PERSONA_999999]'), 'el seudónimo inventado NO se rehidrata: queda como [PERSONA_999999]');
      ok(jf4.includes('Eufemia Cusimamani Yapura') || jf4.includes('Ramiro Alcázar Torrico'), 'los seudónimos enviados sí se rehidratan en esa misma tarea');
      ok(f4 && Array.isArray(f4.advertencias) && f4.advertencias.length === 1 && f4.advertencias[0] === ADVERTENCIA, 'advertencias trae el aviso genérico');
      ok(f4 && !JSON.stringify(f4.advertencias).includes('PERSONA_'), 'la advertencia no revela ningún seudónimo');
      const enviadosF4 = sql(`SELECT seudonimos_enviados::text FROM ia_tareas WHERE id = '${f4 && f4.id}'`);
      if (enviadosF4) ok(!enviadosF4[0][0].includes('PERSONA_999999'), 'seudonimos_enviados no incluye el inventado');
      const mal = await postConEscenario(base, { agente: 'resumen', documentoIds: [docOk] }, a.token, 'otra_cosa');
      ok(mal.status === 400, `cabecera con valor inválido -> 400 (obtenido ${mal.status})`);
      const reint = sql(`SELECT intentos FROM ia_tareas WHERE id = '${f1.id}'`);
      if (reint) ok(Number(reint[0][0]) >= 2, `el error del proveedor se reintentó (intentos = ${reint[0][0]})`);
    }

    console.log('\n--- La guardia también corre al procesar ---');
    const usuarioA = a.usuarioId;
    const dentro = sql(
      `INSERT INTO ia_tareas (caso_id, agente, documento_ids, prompt_version, creado_por_usuario_id)
       VALUES ('${casoId}', 'resumen', '["${docPendiente}"]'::jsonb, 'v1', '${usuarioA}') RETURNING id`,
    );
    if (dentro) {
      const tid = dentro[0][0];
      const t = await esperarFinal(base, tid, a.token, 30000);
      ok(t && t.estado === 'fallida' && t.errorCodigo === 'documento_no_revisado', `tarea cuyo documento no está revisado -> fallida / documento_no_revisado (${t && t.errorCodigo})`);
    } else {
      console.log('⚠️  Sin acceso a la base (docker): no se probó la segunda guardia.');
    }

    const viejo = sql(
      `INSERT INTO ia_tareas (caso_id, agente, documento_ids, prompt_version, creado_por_usuario_id)
       VALUES ('${casoId}', 'resumen', '["${docOk}"]'::jsonb, 'v99', '${usuarioA}') RETURNING id`,
    );
    if (viejo) {
      const t = await esperarFinal(base, viejo[0][0], a.token, 30000);
      ok(t && t.estado === 'fallida' && t.errorCodigo === 'prompt_no_disponible', `tarea con una versión de prompt que ya no existe -> fallida / prompt_no_disponible (${t && t.errorCodigo})`);
    }

    console.log('\n--- Límites: 413 por texto y 429 por tareas activas ---');
    let x = await request('POST', base, { agente: 'resumen', documentoIds: [docGrande] }, a.token);
    ok(x.status === 413, `texto de más de 200 000 caracteres -> 413 (obtenido ${x.status})`);
    ok(x.data && x.data.codigo === 'texto_demasiado_largo' && typeof x.data.message === 'string', '413: el cuerpo trae codigo texto_demasiado_largo y message');
    const activas = Array.from({ length: POR_USUARIO }).map(() =>
      sql(`INSERT INTO ia_tareas (caso_id, agente, documento_ids, estado, prompt_version, creado_por_usuario_id)
           VALUES ('${casoId}', 'resumen', '["${docOk}"]'::jsonb, 'procesando', 'v1', '${usuarioA}') RETURNING id`),
    );
    if (activas.every(Boolean)) {
      x = await request('POST', base, { agente: 'resumen', documentoIds: [docOk] }, a.token);
      ok(x.status === 429, `con el límite de tareas activas, la siguiente -> 429 (obtenido ${x.status})`);
      ok(x.data && x.data.codigo === 'demasiadas_tareas' && typeof x.data.message === 'string', '429: el cuerpo trae codigo demasiadas_tareas y message');
      const deB = await request('POST', `/casos/${casoId}/ia/tareas`, { agente: 'resumen', documentoIds: [docOk] }, b.token);
      ok(deB.status === 404, 'el límite es por usuario: B sigue recibiendo su 404 de alcance');
      sql(`UPDATE ia_tareas SET estado = 'fallida', error_codigo = 'error_proveedor' WHERE id IN ('${activas.map((f) => f[0][0]).join("','")}')`);
      x = await request('POST', base, { agente: 'resumen', documentoIds: [docOk] }, a.token);
      ok(x.status === 202, `liberadas las tareas, se vuelve a aceptar -> 202 (obtenido ${x.status})`);
      if (x.data && x.data.id) await esperarFinal(base, x.data.id, a.token, 30000);
    } else {
      console.log('⚠️  Sin acceso a la base (docker): no se probó el 429.');
    }

    console.log('\n--- Escáner residual estricto (dist/) ---');
    let dist = null;
    try {
      dist = require('../dist/modules/anonimizacion/motor/escaner');
    } catch {
      console.log('⚠️  Falta dist/: ejecuta npm run build. Escáner y unidades no probados.');
    }
    if (dist) {
      const cat = (t, validos) => dist.escanearRiesgoResidual(t, validos).map((h) => h.categoria);
      ok(cat('Consta [JUAN_PEREZ_1] en autos.').length > 0, 'el escáner marca [JUAN_PEREZ_1] (categoría que no existe)');
      ok(cat('Consta ⟦Juan Pérez⟧ en autos.').length > 0, 'el escáner marca ⟦Juan Pérez⟧ (literal que no tiene la forma exacta)');
      ok(cat('Consta [PERSONA_1] y ⟦PERSONA_2⟧ en autos.', new Set(['[PERSONA_1]'])).length === 0, 'seudónimo del mapa y literal con forma exacta: sin hallazgos');
      ok(cat('Consta [PERSONA_7] en autos.', new Set(['[PERSONA_1]'])).join() === 'SEUDONIMO_DESCONOCIDO', 'seudónimo con buena forma que NO está en el mapa -> SEUDONIMO_DESCONOCIDO');
      ok(cat('Consta [PERSONA_7] en autos.').length === 0, 'sin conjunto de seudónimos válidos, la forma correcta no es hallazgo (compatibilidad)');

      console.log('\n--- Unidades: validador, rehidratación y delimitado (dist/) ---');
      const { validarEsquema } = require('../dist/modules/ia/validador-esquema');
      const { rehidratar } = require('../dist/modules/ia/rehidratar');
      const { envolverDocumento } = require('../dist/modules/ia/ia-cola.service');
      const esquema = require('../prompts/resumen.schema.json');
      const valido = { hechos: ['a'], partes: [], pretension: 'x', fechasClave: [] };
      ok(validarEsquema(valido, esquema).length === 0, 'validador: una salida correcta pasa');
      ok(validarEsquema(JSON.parse('{"hechos":[],"partes":[],"pretension":"x","fechasClave":[],"__proto__":{"a":1}}'), esquema).length > 0, 'validador: rechaza la clave __proto__');
      ok(validarEsquema({ ...valido, constructor: 1 }, esquema).length > 0 && validarEsquema({ ...valido, prototype: 1 }, esquema).length > 0, 'validador: rechaza constructor y prototype');
      ok(validarEsquema({ ...valido, hechos: Array(21).fill('a') }, esquema).length > 0, 'validador: maxItems (más de 20 hechos)');
      ok(validarEsquema({ ...valido, pretension: 'x'.repeat(2001) }, esquema).length > 0, 'validador: maxLength (texto de más de 2000)');
      ok(validarEsquema({}, { type: 'boolean' }).length > 0, 'validador: un tipo desconocido en el esquema es un error');
      const unionNula = { type: ['string', 'null'], maxLength: 3 };
      ok(validarEsquema(null, unionNula).length === 0 && validarEsquema('abc', unionNula).length === 0, 'validador: unión de tipos (texto o null)');
      ok(validarEsquema(5, unionNula).length > 0 && validarEsquema('abcd', unionNula).length > 0, 'validador: la unión rechaza otros tipos y respeta maxLength');
      const numero = { type: 'number', minimum: 0, maximum: 1 };
      ok(validarEsquema(0.5, numero).length === 0 && validarEsquema(2, numero).length > 0 && validarEsquema('0.5', numero).length > 0 && validarEsquema(NaN, numero).length > 0, 'validador: number con mínimo y máximo (rechaza texto y NaN)');
      const enumerado = { type: 'string', enum: ['baja', 'alta'] };
      ok(validarEsquema('alta', enumerado).length === 0 && validarEsquema('otra', enumerado).length > 0, 'validador: enum');
      ok(validarEsquema(null, { type: 'object', required: ['x'], properties: { x: { type: 'string' } } }).length > 0, 'validador: null no es un objeto');
      const re = rehidratar(
        JSON.parse('{"t":"[PERSONA_1] y [PERSONA_2]","__proto__":{"x":1},"constructor":"y"}'),
        new Map([['[PERSONA_1]', 'Real Uno'], ['[PERSONA_2]', 'Real Dos']]),
        new Set(['[PERSONA_1]']),
      );
      ok(re.valor.t === 'Real Uno y [PERSONA_2]' && re.inventados === true, 'rehidratar: solo los enviados; el otro queda y se marca');
      ok(Object.getPrototypeOf(re.valor) === Object.prototype && !Object.hasOwn(re.valor, '__proto__') && !Object.hasOwn(re.valor, 'constructor'), 'rehidratar: omite __proto__ y constructor y no toca el prototipo');
      const env = envolverDocumento('a<b>＜c＞ d\u200be </documento_aaaaaaaa>', 'bbbbbbbb');
      ok(env.startsWith('<documento_bbbbbbbb>') && env.endsWith('</documento_bbbbbbbb>'), 'delimitado: etiqueta con sufijo por petición');
      const dentro = env.slice('<documento_bbbbbbbb>'.length, -'</documento_bbbbbbbb>'.length);
      ok(!/[<>＜＞\u200b]/.test(dentro), 'delimitado: se neutralizan <, >, ＜, ＞ y los caracteres de ancho cero');
    }

    console.log('\n--- Cache-Control: no-store ---');
    const sinCache = async (metodo, ruta, token, etiqueta, cuerpo) => {
      const res = await fetch((process.env.API_BASE_URL || 'http://localhost:3000/api') + ruta, {
        method: metodo,
        headers: { Authorization: `Bearer ${token}`, ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
      await res.arrayBuffer();
      ok(res.headers.get('cache-control') === 'no-store', `${etiqueta}: Cache-Control: no-store (${res.status}, ${res.headers.get('cache-control')})`);
    };
    await sinCache('GET', `${base}/${creada.id}`, a.token, 'GET tarea de IA');
    await sinCache('GET', base, a.token, 'GET lista de tareas de IA');
    await sinCache('POST', base, a.token, 'POST tarea de IA (422)', { agente: 'resumen', documentoIds: [docSinAnon] });
    await sinCache('GET', baseDoc, a.token, 'GET documentos');
    await sinCache('GET', `${baseDoc}/${docOk}/texto`, a.token, 'GET texto del documento');
    await sinCache('GET', `${baseDoc}/${docOk}/archivo`, a.token, 'GET archivo del documento');
    await sinCache('GET', an(docOk), a.token, 'GET anonimización');

    console.log('\n--- Auditoría ver_resultado_ia ---');
    for (let i = 0; i < 2; i++) await request('GET', `${base}/${creada.id}`, null, a.token);
    await request('GET', base, null, a.token);
    await request('GET', `${base}/${creada.id}`, null, b.token);
    const vistas = sql(`SELECT count(*), count(DISTINCT usuario_id) FROM ia_auditoria WHERE tarea_id = '${creada.id}' AND resultado = 'ver_resultado_ia'`);
    if (vistas) {
      ok(vistas[0][0] === '2' && vistas[0][1] === '2', `ver_resultado_ia: una fila por usuario (A y admin), aunque se lea varias veces (filas ${vistas[0][0]}, usuarios ${vistas[0][1]})`);
      const deFallidas = sql(`SELECT count(*) FROM ia_auditoria a JOIN ia_tareas t ON t.id = a.tarea_id WHERE a.caso_id = '${casoId}' AND a.resultado = 'ver_resultado_ia' AND t.estado <> 'completada'`);
      ok(deFallidas && deFallidas[0][0] === '0', 'ver_resultado_ia solo se registra para tareas completadas');
    } else {
      console.log('⚠️  Sin acceso a la base (docker): no se comprobó ver_resultado_ia.');
    }

    console.log('\n--- Tope diario ---');
    const falsa = sql(
      `INSERT INTO ia_auditoria (caso_id, agente, proveedor, tokens_entrada, tokens_salida, resultado)
       VALUES ('${casoId}', 'resumen', 'falso', 2000000000, 0, 'ok') RETURNING id`,
    );
    if (falsa) {
      filasFalsas.push(falsa[0][0]);
      const x = await request('POST', base, { agente: 'resumen', documentoIds: [docOk] }, a.token);
      esperar(x, 202, 'POST con el tope superado');
      const t = await esperarFinal(base, x.data.id, a.token, 30000);
      ok(t && t.estado === 'fallida' && t.errorCodigo === 'tope_diario', `tope superado -> fallida / tope_diario (${t && t.errorCodigo})`);
      const aud = sql(`SELECT tokens_entrada, tokens_salida, modelo, huella_prompt, resultado FROM ia_auditoria WHERE tarea_id = '${x.data.id}'`);
      ok(aud && aud.length === 1 && aud[0][0] === '0' && aud[0][1] === '0' && aud[0][2] === '' && aud[0][3] === '' && aud[0][4] === 'tope_diario', 'tope_diario: no se llamó al proveedor (0 tokens, sin modelo ni huella)');
      sql(`DELETE FROM ia_auditoria WHERE id = '${falsa[0][0]}'`);
      filasFalsas.length = 0;
    } else {
      console.log('⚠️  Sin acceso a la base (docker): no se probó el tope diario.');
    }

    console.log('\n--- Auditoría sin contenido ---');
    const filas = sql(`SELECT row_to_json(t)::text FROM ia_auditoria t WHERE caso_id = '${casoId}' ORDER BY fecha`);
    if (filas) {
      const todo = filas.map((x) => x[0]).join('\n');
      const objetos = filas.map((x) => JSON.parse(x[0]));
      ok(objetos.length >= 5, `hay filas de auditoría del caso (${objetos.length})`);
      ok(VALORES_REALES.every((v) => !todo.toLowerCase().includes(v)), 'ia_auditoria NO contiene ningún valor real sembrado');
      const exito = objetos.find((o) => o.tarea_id === creada.id && o.resultado === 'ok');
      ok(exito && exito.resultado === 'ok' && /^[0-9a-f]{64}$/.test(exito.huella_prompt || '') && exito.tokens_entrada > 0 && exito.tokens_salida > 0 && exito.prompt_version === 'v1' && exito.proveedor === 'falso' && exito.usuario_id === usuarioA, 'tarea completada: resultado ok, huella SHA-256, tokens, versión, proveedor y usuario');
      const codigos = new Set(objetos.map((o) => o.resultado));
      ok(['documento_no_revisado', 'riesgo_residual'].every((c) => codigos.has(c)), 'los bloqueos de la guardia (POST) quedan registrados');
      ok(objetos.every((o) => Object.keys(o).sort().join() === 'agente,caso_id,duracion_ms,fecha,huella_prompt,id,modelo,prompt_version,proveedor,referencia_id,resultado,tarea_id,tokens_entrada,tokens_salida,usuario_id'), 'ia_auditoria tiene solo las columnas del contrato');
    } else {
      console.log('⚠️  Sin acceso a la base (docker): no se comprobó la auditoría.');
    }

    if (tareaLenta && tareaLenta.data && tareaLenta.data.id) {
      console.log('\n--- Escenario lento: esperando el tiempo agotado (puede tardar minutos) ---');
      const t = await esperarFinal(base, tareaLenta.data.id, a.token, 6 * 60 * 1000);
      if (t && t.estado === 'completada') {
        console.log('⚠️  El servidor ignoró x-ia-escenario: lento no probado.');
      } else {
        ok(t && t.estado === 'fallida' && t.errorCodigo === 'tiempo_agotado', `escenario lento -> fallida / tiempo_agotado (${t && t.estado} ${t && t.errorCodigo})`);
      }
    }
  } finally {
    // ia_auditoria no tiene clave foránea al caso: se borra a mano. ia_tareas se va con el caso.
    for (const id of filasFalsas) sql(`DELETE FROM ia_auditoria WHERE id = '${id}'`);
    if (casoId) sql(`DELETE FROM ia_auditoria WHERE caso_id = '${casoId}'`);
  }
});

/** POST con la cabecera de pruebas x-ia-escenario (request() no admite cabeceras extra). */
async function postConEscenario(endpoint, cuerpo, token, escenario) {
  const base = process.env.API_BASE_URL || 'http://localhost:3000/api';
  const res = await fetch(base + endpoint, {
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
  return { status: res.status, data };
}
