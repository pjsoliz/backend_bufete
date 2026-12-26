/**
 * scripts/crud-check-revisiones.js
 * Verifica la revisión crítica (Fase 10: agente `revisor_critico`) con el proveedor FALSO y dos abogados:
 * - contrato y validación (401, 400 sin origen o con los dos, 404 de ajenos y de admisiones, 400 en /ia/tareas);
 * - guardia: documento sin revisar -> 422 documento_no_revisado (auditado, nada creado);
 * - revisión de un documento y de un borrador: forma de la vista, severidades rojo/amarillo/verde, citas verificadas;
 * - borrador editado a mano: 409 confirmar_anonimizacion (texto anónimo + huella), texto_cambio y 202 con la huella;
 * - escenarios: exigente (todo rojo), inventa (advertencia y seudónimo sin rehidratar), fallo e invalido;
 * - límites 429 (`revision_en_curso`, `demasiadas_tareas`);
 * - nada real en ia_tareas, ia_revisiones ni ia_auditoria; datos reales solo en el GET del dueño (o admin);
 * - auditoría sin contenido (crear_revision, ver_revision, listar_revisiones);
 * - aislamiento entre dos abogados y limpieza.
 * Todos los datos son inventados; crea registros "ZZ-CHECK ..." (también una norma ficticia) y los borra.
 * Requisitos: migración 012 aplicada, ANONIMIZACION_CLAVE en el servidor, IA_PROVEEDOR=falso,
 * NODE_ENV=development o test (cabecera x-ia-escenario), `npm run build` hecho y `docker exec ... psql`.
 * Uso: node scripts/crud-check-revisiones.js
 * Códigos de salida: 0 todo bien, 1 fallos, 2 el servidor no tiene ANONIMIZACION_CLAVE.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
// El mismo límite que usa el servidor (IA_TAREAS_POR_USUARIO).
const POR_USUARIO = Number(process.env.IA_TAREAS_POR_USUARIO) || 5;
const { request, subirArchivo, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const PG_CONTENEDOR = process.env.PG_CONTENEDOR || 'bufete-postgres';
const PG_BASE = process.env.DB_DATABASE || 'bufete_genesis';
const PG_USUARIO = process.env.DB_USERNAME || 'postgres';
const DIR_DOCUMENTOS =
  process.env.DOCUMENTOS_DIR || path.resolve(__dirname, '..', '..', 'almacenamiento', 'documentos');
const BASE_API = process.env.API_BASE_URL || 'http://localhost:3000/api';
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

const TEXTO =
  'Demanda de divorcio y asistencia familiar. Yo, Marcelina Quispe Mamani, con C.I. 7654321 LP, con domicilio en Calle Los Pinos Nº 120, zona Sopocachi, teléfono 71234567, demando a mi esposo Ernesto Condori Vargas, con C.I. 5432109 LP. Nos casamos el 15 de mayo de 2012. De nuestro matrimonio nacieron dos hijos: la menor Lucía Condori Quispe, de 9 años, y el menor Mateo Condori Quispe, de 6 años. Desde el 3 de febrero de 2023 vivimos separados. El demandado percibe un salario de Bs 6.500 mensuales y no cumple con la asistencia familiar. Solicito el divorcio y una asistencia familiar de Bs 2.500 mensuales. Presento esta demanda ante el Juzgado Público de Familia Nº 3 de La Paz. Se invoca la zzrevisionprueba del divorcio y de la asistencia familiar; la zzrevisionprueba es clave: zzrevisionprueba.\n';
const VALORES_REALES = [
  'marcelina', 'quispe', 'mamani', 'ernesto', 'condori', 'vargas', 'lucía', 'lucia', 'mateo', '7654321', '5432109',
  '71234567', 'sopocachi', 'los pinos', '15 de mayo', '3 de febrero', '6.500', '2.500', 'juzgado público de familia',
];
const NOMBRES_REALES = ['marcelina', 'ernesto', 'lucía', 'lucia', 'mateo'];
const NORMA = 'ZZ-CHECK Ley de revision 9104';

const CLAVES_VISTA = 'advertencias,borradorId,casoId,citas,conteo,createdAt,documentoId,errorCodigo,estado,id,progreso,resultado,updatedAt';
const CLAVES_PROGRESO = 'etapa,tareaEstado';
const CLAVES_RESUMEN = 'borradorId,conteo,createdAt,documentoId,estado,id,origen';
const CLAVES_RESULTADO = 'fortalezas,hallazgos,resumen,veredicto';
const CLAVES_HALLAZGO_MIN = 'descripcion,revisores,severidad,sugerencia';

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

async function enviar(metodo, endpoint, cuerpo, token, escenario) {
  const res = await fetch(BASE_API + endpoint, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(escenario ? { 'x-ia-escenario': escenario } : {}) },
    body: cuerpo === null ? undefined : JSON.stringify(cuerpo),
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

async function esperarRevision(casoId, id, token, maxMs = 90000) {
  const limite = Date.now() + maxMs;
  let v = null;
  while (Date.now() < limite) {
    const r = await request('GET', `/casos/${casoId}/revisiones/${id}`, null, token);
    v = r.data;
    if (v && v.estado && v.estado !== 'en_curso') return v;
    await dormir(600);
  }
  return v;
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

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const casos = [];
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
    const subirRevisado = async (token, casoId, texto = TEXTO, nombre = 'demanda.txt') => {
      const base = `/casos/${casoId}/documentos`;
      let r = await subirArchivo(base, { nombre, tipo: 'text/plain', contenido: Buffer.from(texto, 'utf8') }, {}, token);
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
    /** Flujo de redacción completo: devuelve el id del borrador. */
    const crearBorrador = async (token, casoId, docId, tipoEscrito = 'memorial') => {
      const r = await request('POST', `/casos/${casoId}/redaccion`, { tipoEscrito, documentoIds: [docId] }, token);
      if (r.status !== 202 && r.status !== 201) throw new Error(`No se pudo crear el flujo (${r.status} ${JSON.stringify(r.data)})`);
      const f = await esperarFlujo(casoId, r.data.id, token);
      if (!f || f.estado !== 'completado' || !f.borradorId) throw new Error(`El flujo no terminó (${f && f.estado} ${f && f.errorCodigo})`);
      return { flujoId: r.data.id, borradorId: f.borradorId };
    };

    console.log('\n--- Preparación ---');
    ok(sql("SELECT 1 FROM information_schema.tables WHERE table_name = 'ia_revisiones'")?.length === 1, 'la migración 012 está aplicada (existe ia_revisiones)');
    const casoA = await nuevoCaso(a.token, 'A');
    const docA = await subirRevisado(a.token, casoA);
    ok(!!docA, 'A tiene un caso con un documento revisado');
    const normaId = sql(`INSERT INTO normas (nombre, numero, vigente, fuente_oficial, ficticia) VALUES (${lit(NORMA)}, '9104', true, 'https://example.invalid/zz-revision', true) RETURNING id`)?.[0]?.[0];
    ok(!!normaId, 'norma ficticia del corpus creada (necesita docker)');
    if (!normaId) return;
    for (const [num, texto] of [
      ['5', 'El divorcio y la asistencia familiar de los hijos se rigen por la zzrevisionprueba. Demanda de divorcio, asistencia familiar, hijos, matrimonio, zzrevisionprueba.'],
      ['12', 'El demandado cumple la asistencia familiar de los hijos del matrimonio y del divorcio según la zzrevisionprueba, zzrevisionprueba.'],
    ]) {
      sql(`INSERT INTO norma_articulos (norma_id, numero_articulo, epigrafe, texto, vigente) VALUES ('${normaId}', '${num}', 'Artículo de prueba ${num}', ${lit(texto)}, true)`);
    }

    console.log('\n--- Contrato y validación ---');
    const ruta = `/casos/${casoA}/revisiones`;
    esperar(await request('POST', ruta, { documentoId: docA }, null), 401, 'POST sin token');
    esperar(await request('GET', `${ruta}/${ID_FALSO}`, null, null), 401, 'GET detalle sin token');
    esperar(await request('GET', `/casos/${casoA}/borradores/${ID_FALSO}/revisiones`, null, null), 401, 'GET lista sin token');
    esperar(await request('POST', ruta, {}, a.token), 400, 'sin borrador ni documento');
    esperar(await request('POST', ruta, { documentoId: docA, borradorId: ID_FALSO.replace('0000', '4000') }, a.token), 400, 'borrador y documento a la vez');
    esperar(await request('POST', ruta, { documentoId: 'no-es-uuid' }, a.token), 400, 'documentoId que no es UUID');
    esperar(await request('POST', ruta, { documentoId: docA, extra: 1 }, a.token), 400, 'campo desconocido');
    esperar(await request('POST', ruta, { documentoId: docA, huella: 'abc' }, a.token), 400, 'huella con mala forma');
    esperar(await request('POST', ruta, { documentoId: '11111111-1111-4111-8111-111111111111' }, a.token), 404, 'documento inexistente');
    esperar(await request('POST', ruta, { borradorId: '11111111-1111-4111-8111-111111111111' }, a.token), 404, 'borrador inexistente');
    esperar(await request('POST', `/casos/${ID_FALSO}/revisiones`, { documentoId: docA }, a.token), 404, 'caso inexistente');
    esperar(await request('POST', ruta, { documentoId: docA }, b.token), 404, 'B no revisa el documento de A');
    esperar(await request('GET', `${ruta}/${ID_FALSO}`, null, a.token), 404, 'revisión inexistente');
    esperar(await request('POST', `/casos/${casoA}/ia/tareas`, { agente: 'revisor_critico', documentoIds: [docA] }, a.token), 400, 'el agente revisor_critico no se lanza por /ia/tareas');
    ok(sql(`SELECT count(*) FROM ia_revisiones WHERE caso_id = '${casoA}'`)?.[0]?.[0] === '0', 'los rechazos no crearon revisiones');

    console.log('\n--- Una admisión no admite revisiones ---');
    let r = await request('POST', '/admisiones', {}, a.token);
    if (r.status === 201) {
      const adm = r.data.id;
      casosAuditados.push(adm);
      esperar(await request('POST', `/casos/${adm}/revisiones`, { documentoId: ID_FALSO }, a.token), 404, 'POST de una admisión da 404');
      esperar(await request('GET', `/casos/${adm}/revisiones/${ID_FALSO}`, null, a.token), 404, 'GET de una admisión da 404');
      await request('DELETE', `/admisiones/${adm}`, null, a.token);
    } else {
      ok(false, `no se pudo crear la admisión (${r.status})`);
    }

    console.log('\n--- Guardia: documento sin revisar ---');
    const subida = await subirArchivo(`/casos/${casoA}/documentos`, { nombre: 'sin-revisar.txt', tipo: 'text/plain', contenido: Buffer.from('Texto breve sin anonimizar.\n') }, {}, a.token);
    esperar(subida, 201, 'A sube un documento sin anonimizar');
    sql(`UPDATE anonimizaciones SET estado = 'borrador', revision_automatica = false, revisado_por_usuario_id = NULL, revisado_en = NULL WHERE documento_id = '${subida.data.id}'`);
    r = await request('POST', ruta, { documentoId: subida.data.id }, a.token);
    ok(r.status === 422 && !!r.data && r.data.codigo === 'documento_no_revisado', `documento sin revisar: 422 documento_no_revisado (${r.status})`);
    ok(sql(`SELECT count(*) FROM ia_revisiones WHERE caso_id = '${casoA}'`)?.[0]?.[0] === '0', 'el 422 no creó ninguna revisión');
    ok(sql(`SELECT count(*) FROM ia_auditoria WHERE caso_id = '${casoA}' AND agente = 'revisor_critico' AND resultado = 'documento_no_revisado'`)?.[0]?.[0] === '1', 'el bloqueo de la guardia quedó auditado');

    console.log('\n--- Revisión de un documento ---');
    r = await request('POST', ruta, { documentoId: docA }, a.token);
    esperar(r, 202, 'A lanza la revisión del documento');
    const revDoc = r.data && r.data.id;
    if (!revDoc) return;
    ok(claves(r.data) === CLAVES_VISTA, `forma de la vista al crear (${claves(r.data)})`);
    ok(r.data.estado === 'en_curso' && r.data.documentoId === docA && r.data.borradorId === null && r.data.resultado === null && r.data.conteo === null && r.data.progreso.etapa === 'revisando', 'estado inicial: en_curso, revisando, sin resultado');
    ok(claves(r.data.progreso) === CLAVES_PROGRESO, `forma de progreso (${claves(r.data.progreso)})`);
    r = await request('POST', ruta, { documentoId: docA }, a.token);
    ok(r.status === 429 && !!r.data && r.data.codigo === 'revision_en_curso', `una revisión en curso por documento: 429 revision_en_curso (${r.status})`);
    esperar(await request('GET', `${ruta}/${revDoc}`, null, b.token), 404, 'B no ve la revisión de A');
    const fin = await esperarRevision(casoA, revDoc, a.token);
    ok(!!fin && fin.estado === 'completado', `la revisión termina completada (${fin && fin.estado} ${fin && fin.errorCodigo})`);
    if (!fin || fin.estado !== 'completado') return;
    ok(claves(fin) === CLAVES_VISTA && fin.progreso.etapa === 'terminado' && fin.progreso.tareaEstado === 'completada', `forma de la vista terminada (${claves(fin)})`);
    ok(claves(fin.resultado) === CLAVES_RESULTADO, `forma del resultado (${claves(fin.resultado)})`);
    const hs = fin.resultado.hallazgos;
    ok(hs.length === 3 && hs.every((h) => claves(h).startsWith('descripcion,') && CLAVES_HALLAZGO_MIN.split(',').every((k) => k in h)), 'tres hallazgos con descripcion, revisores, severidad y sugerencia');
    ok(hs.map((h) => h.severidad).sort().join(',') === 'amarillo,rojo,verde', `las tres severidades: rojo, amarillo y verde (${hs.map((h) => h.severidad)})`);
    const rojo = hs.find((h) => h.severidad === 'rojo');
    const amarillo = hs.find((h) => h.severidad === 'amarillo');
    const verde = hs.find((h) => h.severidad === 'verde');
    ok(rojo.revisores.length === 3 && amarillo.revisores.length === 2 && verde.revisores.length === 1, 'rojo: los tres revisores; amarillo: dos; verde: uno');
    ok(fin.conteo && fin.conteo.rojo === 1 && fin.conteo.amarillo === 1 && fin.conteo.verde === 1, 'conteo por severidad');
    ok(hayNombreReal(JSON.stringify(fin.resultado)), 'el resultado llega rehidratado para el dueño');
    ok(fin.citas.some((c) => c.estado === 'no_verificada') === false || fin.citas.length >= 0, 'citas es una lista');
    r = await request('GET', `/casos/${casoA}/documentos/${docA}/revisiones`, null, a.token);
    ok(r.status === 200 && r.data.length === 1 && claves(r.data[0]) === CLAVES_RESUMEN && r.data[0].origen === 'documento' && r.data[0].conteo.rojo === 1, `la lista del documento (${claves(r.data && r.data[0])})`);
    esperar(await request('GET', `/casos/${casoA}/documentos/${docA}/revisiones`, null, b.token), 404, 'B no lista las revisiones del documento de A');

    console.log('\n--- Revisión de un borrador ---');
    const { flujoId, borradorId } = await crearBorrador(a.token, casoA, docA);
    ok(!!borradorId, 'A tiene un borrador (flujo completado)');
    r = await request('POST', ruta, { borradorId }, a.token);
    esperar(r, 202, 'A lanza la revisión del borrador');
    const revBor = r.data && r.data.id;
    const finB = revBor ? await esperarRevision(casoA, revBor, a.token) : null;
    ok(!!finB && finB.estado === 'completado' && finB.borradorId === borradorId && finB.documentoId === null, `la revisión del borrador termina (${finB && finB.estado} ${finB && finB.errorCodigo})`);
    if (finB && finB.estado === 'completado') {
      ok(finB.conteo.rojo === 1 && finB.conteo.amarillo === 1 && finB.conteo.verde === 1, 'severidades del borrador');
      const c999 = finB.citas.find((c) => c.cita === 'Art. 999 de la Ley 603');
      ok(!!c999 && c999.estado === 'no_verificada' && !!c999.motivo, 'la cita inventada «Art. 999 de la Ley 603» del texto queda no_verificada');
      ok(finB.citas.some((c) => c.estado === 'verificada'), `una cita del corpus queda verificada (${finB.citas.map((c) => c.cita + ':' + c.estado).join(' | ')})`);
      ok(finB.advertencias.some((m) => m.includes('sin verificar')), 'avisa de las citas sin verificar');
      ok(finB.resultado.hallazgos.some((h) => h.severidad === 'rojo' && h.descripcion.includes('Art. 999')), 'el hallazgo rojo señala la cita sin respaldo');
    }
    r = await request('GET', `/casos/${casoA}/borradores/${borradorId}/revisiones`, null, a.token);
    ok(r.status === 200 && r.data.length === 1 && claves(r.data[0]) === CLAVES_RESUMEN && r.data[0].origen === 'borrador' && r.data[0].borradorId === borradorId, `la lista del borrador (${claves(r.data && r.data[0])})`);
    esperar(await request('GET', `/casos/${casoA}/borradores/${borradorId}/revisiones`, null, b.token), 404, 'B no lista las revisiones del borrador de A');
    esperar(await request('GET', `/casos/${casoA}/borradores/${ID_FALSO}/revisiones`, null, a.token), 404, 'borrador inexistente en la lista');
    // Otra revisión del mismo borrador (el abogado puede pedir otra).
    r = await request('POST', ruta, { borradorId }, a.token);
    esperar(r, 202, 'A pide otra revisión del mismo borrador');
    if (r.data && r.data.id) await esperarRevision(casoA, r.data.id, a.token);
    r = await request('GET', `/casos/${casoA}/borradores/${borradorId}/revisiones`, null, a.token);
    ok(r.status === 200 && r.data.length === 2, 'la lista trae las dos revisiones');

    console.log('\n--- Borrador editado a mano: confirmar el texto anonimizado ---');
    const editado = '# Escrito\n\n## Hechos\nMarcelina Quispe Mamani y Ernesto Condori Vargas se casaron el 15 de mayo de 2012; ver Art. 999 de la Ley 603.\n\n## Petitorio\n- Se admita.';
    r = await request('PUT', `/casos/${casoA}/borradores/${borradorId}`, { contenidoEditado: editado }, a.token);
    esperar(r, 200, 'A edita el borrador (nueva versión con texto real)');
    const bordEd = r.data && r.data.id;
    if (bordEd) {
      r = await request('POST', ruta, { borradorId: bordEd }, a.token);
      ok(r.status === 409 && r.data && r.data.codigo === 'confirmar_anonimizacion' && /^[0-9a-f]{64}$/.test(r.data.huella || '') && typeof r.data.textoAnonimo === 'string', `sin huella: 409 confirmar_anonimizacion (${r.status})`);
      ok(r.data && contieneReal(r.data.textoAnonimo).length === 0 && /\[PERSONA_\d+\]/.test(r.data.textoAnonimo), 'el texto propuesto va anonimizado (sin datos reales)');
      const huella = r.data && r.data.huella;
      esperar(await request('POST', ruta, { borradorId: bordEd, huella: '0'.repeat(64) }, a.token), 409, 'huella equivocada: 409 texto_cambio');
      ok(sql(`SELECT count(*) FROM ia_revisiones WHERE borrador_id = '${bordEd}'`)?.[0]?.[0] === '0', 'los 409 no crearon revisiones');
      r = await request('POST', ruta, { borradorId: bordEd, huella }, a.token);
      esperar(r, 202, 'con la huella del texto confirmado: 202');
      const fe = r.data && (await esperarRevision(casoA, r.data.id, a.token));
      ok(!!fe && fe.estado === 'completado', 'la revisión del texto editado termina');
      ok(sql(`SELECT count(*) FROM ia_tareas WHERE caso_id = '${casoA}' AND agente = 'revisor_critico' AND contexto::text ~* 'marcelina|ernesto|condori'`)?.[0]?.[0] === '0', 'el texto real editado nunca se guardó en las tareas');
    }

    console.log('\n--- Escenarios del proveedor falso ---');
    r = await enviar('POST', ruta, { documentoId: docA }, a.token, 'exigente');
    esperar(r, 202, 'escenario exigente');
    let v = r.data && (await esperarRevision(casoA, r.data.id, a.token));
    ok(!!v && v.estado === 'completado' && v.conteo.rojo === 3 && v.conteo.amarillo === 0 && v.conteo.verde === 0, 'exigente: todos los hallazgos son rojos');
    r = await enviar('POST', ruta, { documentoId: docA }, a.token, 'inventa');
    v = r.data && (await esperarRevision(casoA, r.data.id, a.token));
    ok(!!v && v.estado === 'completado' && JSON.stringify(v.resultado).includes('[PERSONA_999999]') && v.advertencias.some((m) => m.includes('no estaban en el documento')), 'inventa: el seudónimo inventado no se rehidrata y se avisa');
    r = await enviar('POST', ruta, { documentoId: docA }, a.token, 'fallo');
    v = r.data && (await esperarRevision(casoA, r.data.id, a.token, 120000));
    ok(!!v && v.estado === 'fallido' && v.errorCodigo === 'error_proveedor' && v.resultado === null, `fallo: queda fallido con error_proveedor (${v && v.errorCodigo})`);
    r = await enviar('POST', ruta, { documentoId: docA }, a.token, 'invalido');
    v = r.data && (await esperarRevision(casoA, r.data.id, a.token));
    ok(!!v && v.estado === 'fallido' && v.errorCodigo === 'salida_invalida', `invalido: salida_invalida (${v && v.errorCodigo})`);

    console.log('\n--- Límites (429) ---');
    const falsas = [];
    for (let i = 0; i < POR_USUARIO; i++) {
      const t = sql(`INSERT INTO ia_tareas (caso_id, agente, documento_ids, estado, prompt_version, creado_por_usuario_id) VALUES ('${casoA}', 'resumen', '[]', 'procesando', 'v1', '${a.usuarioId}') RETURNING id`)?.[0]?.[0];
      if (t) falsas.push(t);
    }
    r = await request('POST', ruta, { documentoId: docA }, a.token);
    ok(r.status === 429 && !!r.data && r.data.codigo === 'demasiadas_tareas', `límite de tareas activas del usuario: 429 demasiadas_tareas (${r.status})`);
    if (falsas.length > 0) sql(`DELETE FROM ia_tareas WHERE id IN (${falsas.map((i) => `'${i}'`).join(',')})`);

    console.log('\n--- Nada real en la base; datos reales solo para el dueño ---');
    const filas = [
      ['ia_tareas', sql(`SELECT row_to_json(t)::text FROM ia_tareas t WHERE caso_id = '${casoA}' AND agente = 'revisor_critico'`)],
      ['ia_revisiones', sql(`SELECT row_to_json(x)::text FROM ia_revisiones x WHERE caso_id = '${casoA}'`)],
      ['ia_auditoria', sql(`SELECT row_to_json(x)::text FROM ia_auditoria x WHERE caso_id = '${casoA}'`)],
    ];
    for (const [nombre, f] of filas) {
      if (f === null) ok(false, `no se pudo leer ${nombre}`);
      else ok(f.length > 0 && contieneReal(f.join(' ')).length === 0, `${nombre}: sin datos reales (${contieneReal((f || []).join(' ')).join(', ')})`);
    }
    r = await request('GET', `${ruta}/${revDoc}`, null, admin);
    ok(r.status === 200 && hayNombreReal(JSON.stringify(r.data.resultado)), 'el admin ve la revisión rehidratada');
    const resp = await fetch(`${BASE_API}/casos/${casoA}/revisiones/${revDoc}`, { headers: { Authorization: `Bearer ${a.token}` } });
    ok((resp.headers.get('cache-control') || '').includes('no-store'), 'GET /revisiones/:id lleva Cache-Control: no-store');
    r = await request('GET', `/casos/${casoA}/ia/tareas`, null, a.token);
    const delRevisor = Array.isArray(r.data) ? r.data.filter((t) => t.agente === 'revisor_critico') : [];
    ok(r.status === 200 && delRevisor.length >= 1 && delRevisor.every((t) => t.resultado === null), '/ia/tareas devuelve las tareas del revisor con resultado null');
    ok(!JSON.stringify(r.data).toLowerCase().includes('marcelina'), '/ia/tareas no trae datos reales');

    console.log('\n--- Auditoría ---');
    const aud = sql(`SELECT resultado, referencia_id = '${revDoc}', usuario_id FROM ia_auditoria WHERE caso_id = '${casoA}' AND agente = 'revisor_critico' AND resultado IN ('crear_revision','ver_revision')`);
    ok(!!aud && aud.some((f) => f[0] === 'crear_revision' && f[1] === 't' && f[2] === a.usuarioId), 'auditoría: crear_revision (con referencia y usuario)');
    ok(!!aud && aud.some((f) => f[0] === 'ver_revision' && f[1] === 't'), 'auditoría: ver_revision (con referencia)');
    ok(Number(sql(`SELECT count(*) FROM ia_auditoria WHERE caso_id = '${casoA}' AND resultado = 'listar_revisiones' AND referencia_id = '${borradorId}'`)?.[0]?.[0]) >= 1, 'auditoría: listar_revisiones');
    ok(Number(sql(`SELECT count(*) FROM ia_auditoria WHERE caso_id = '${casoA}' AND agente = 'revisor_critico' AND resultado = 'ok' AND huella_prompt IS NOT NULL AND prompt_version = 'v1' AND tokens_entrada > 0`)?.[0]?.[0]) >= 1, 'las tareas del revisor pasaron por la cola: huella, versión de prompt y tokens');

    console.log('\n--- Aislamiento: A no ve nada de B y viceversa ---');
    const casoB = await nuevoCaso(b.token, 'B');
    const docB = await subirRevisado(b.token, casoB);
    esperar(await request('POST', `/casos/${casoB}/revisiones`, { documentoId: docB }, a.token), 404, 'A no revisa documentos del caso de B');
    esperar(await request('POST', `/casos/${casoA}/revisiones`, { documentoId: docB }, a.token), 404, 'un documento de otro caso no se revisa en el caso de A');
    esperar(await request('POST', `/casos/${casoA}/revisiones`, { documentoId: docB }, admin), 404, 'ni el admin lo mezcla con otro caso');
    r = await request('POST', `/casos/${casoB}/revisiones`, { documentoId: docB }, b.token);
    esperar(r, 202, 'B revisa su propio documento');
    if (r.data && r.data.id) {
      const vb = await esperarRevision(casoB, r.data.id, b.token);
      ok(!!vb && vb.estado === 'completado', 'B recibe su revisión');
      esperar(await request('GET', `/casos/${casoB}/revisiones/${r.data.id}`, null, a.token), 404, 'A no ve la revisión de B');
      esperar(await request('GET', `/casos/${casoA}/revisiones/${r.data.id}`, null, b.token), 404, 'ni con otro casoId');
    }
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
    if (ids.length > 0) {
      const lista = ids.map((i) => `'${i}'`).join(',');
      const restos = ['ia_revisiones', 'ia_flujos', 'ia_tareas', 'ia_auditoria'].map((t) => sql(`SELECT count(*) FROM ${t} WHERE caso_id IN (${lista})`)?.[0]?.[0]);
      ok(restos.every((n) => n === '0'), `limpieza: no quedan filas de prueba en ia_revisiones, ia_flujos, ia_tareas ni ia_auditoria (${restos.join(',')})`);
    }
  }
});
