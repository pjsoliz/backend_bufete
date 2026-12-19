/**
 * scripts/crud-check-agente.js
 * Verifica el módulo Agente (Fase 9: chat con recepcionista y especialista de Familia) con el proveedor FALSO y dos
 * abogados:
 * - contrato (401, 400, 404, especialidades) y forma exacta de conversaciones y mensajes;
 * - sin caso: un dato personal -> 422 riesgo_residual (solo posiciones); un texto limpio -> 202 y respuesta `listo`;
 * - enrutador: Familia vs fuera de alcance («penal»);
 * - con caso: 409 confirmar_anonimizacion, con huella 202, huella alterada 409 texto_cambio; rehidratación solo para
 *   el dueño o el admin; nada real en ia_mensajes, ia_tareas ni ia_auditoria;
 * - citas: una del corpus `verificada` y la inventada `no_verificada` (con advertencia);
 * - límites: 429 mensaje_en_curso y demasiados_mensajes; 413 texto_demasiado_largo; 409 al borrar con un mensaje en curso;
 * - vínculos (404 de otro caso o de otro abogado) y requisitos del escrito;
 * - aislamiento: B recibe 404 en todo lo de A; borrado en cascada y limpieza.
 * Todos los datos son inventados; crea registros "ZZ-CHECK ..." y los borra.
 * Requisitos: migración 011_agente.sql aplicada, ANONIMIZACION_CLAVE en el servidor, IA_PROVEEDOR=falso,
 * NODE_ENV=development o test (cabecera x-ia-escenario) y `docker exec ... psql`.
 * Uso: node scripts/crud-check-agente.js
 * Códigos de salida: 0 todo bien, 1 fallos, 2 el servidor no tiene ANONIMIZACION_CLAVE.
 */
const { execFileSync } = require('child_process');
const { request, subirArchivo, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const PG_CONTENEDOR = process.env.PG_CONTENEDOR || 'bufete-postgres';
const PG_BASE = process.env.DB_DATABASE || 'bufete_genesis';
const PG_USUARIO = process.env.DB_USERNAME || 'postgres';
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

// Documento ficticio (todo inventado).
const TEXTO =
  'Demanda de divorcio y asistencia familiar. Yo, Marcelina Quispe Mamani, con C.I. 7654321 LP, con domicilio en Calle Los Pinos Nº 120, zona Sopocachi, teléfono 71234567, demando a mi esposo Ernesto Condori Vargas, con C.I. 5432109 LP. Nos casamos el 15 de mayo de 2012. De nuestro matrimonio nacieron dos hijos: la menor Lucía Condori Quispe y el menor Mateo Condori Quispe. El demandado percibe un salario de Bs 6.500 mensuales y no cumple con la asistencia familiar.\n';
const VALORES_REALES = ['marcelina', 'quispe', 'mamani', 'ernesto', 'condori', 'vargas', '7654321', '5432109', '71234567', 'sopocachi', 'los pinos'];
const hayReal = (texto) => {
  const t = String(texto).toLowerCase();
  return VALORES_REALES.filter((v) => t.includes(v));
};

const CLAVES_MENSAJE = 'advertencias,citas,citasACuidar,createdAt,errorCodigo,especialidad,estado,id,referencia,respuesta,rol,texto';
const CLAVES_RESPUESTA = 'accionSugerida,confianza,faltantes,fuentesNoVerificables,texto';
const CLAVES_CONVERSACION = 'casoId,especialidad,id,mensajes,titulo';
const CLAVES_RESUMEN = 'casoCodigo,casoId,especialidad,id,procesando,titulo,ultimoMensajeEn';
const CLAVES_ESPECIALIDAD = 'clave,disponible,nombre,normas';
const CLAVES_ENVIO = 'mensajeAbogado,respuesta';
const CLAVES_REQUISITOS = 'documentosRevisados,faltantes,listo,tipoEscrito';

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const claves = (o) => Object.keys(o || {}).sort().join(',');

async function esperarMensaje(conv, id, token, maxMs = 60000) {
  const limite = Date.now() + maxMs;
  let m = null;
  while (Date.now() < limite) {
    const r = await request('GET', `/agente/conversaciones/${conv}/mensajes/${id}`, null, token);
    m = r.data;
    if (m && m.estado && m.estado !== 'procesando') return m;
    await dormir(700);
  }
  return m;
}

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const casos = [];
  const convs = [];
  try {
    const conv = async (token, cuerpo) => {
      const r = await request('POST', '/agente/conversaciones', cuerpo || {}, token);
      if (r.status === 201) convs.push(r.data.id);
      return r;
    };
    const enviar = (id, cuerpo, token, escenario) => {
      // `request` no admite cabeceras propias: se usa fetch para el escenario.
      if (!escenario) return request('POST', `/agente/conversaciones/${id}/mensajes`, cuerpo, token);
      return fetch(`${process.env.API_BASE_URL || 'http://localhost:3000/api'}/agente/conversaciones/${id}/mensajes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-ia-escenario': escenario },
        body: JSON.stringify(cuerpo),
      }).then(async (res) => ({ status: res.status, data: await res.json().catch(() => null) }));
    };

    console.log('\n--- Contrato y especialidades ---');
    esperar(await request('GET', '/agente/especialidades', null, null), 401, 'sin token');
    let r = await request('GET', '/agente/especialidades', null, a.token);
    esperar(r, 200, 'A lista las especialidades');
    ok(Array.isArray(r.data) && r.data.every((e) => claves(e) === CLAVES_ESPECIALIDAD), 'forma de cada especialidad');
    const familia = Array.isArray(r.data) ? r.data.find((e) => e.clave === 'familia') : null;
    ok(!!familia && familia.disponible === true && familia.normas.some((n) => n.nombre === 'Ley 603' && n.articulos > 0), 'Familia disponible con Ley 603 y su número de artículos');
    ok(Array.isArray(r.data) && r.data.some((e) => e.clave === 'penal' && e.disponible === false), 'Penal aparece como no disponible');
    esperar(await request('POST', '/agente/conversaciones', { casoId: 'no-uuid' }, a.token), 400, 'casoId no UUID');
    esperar(await request('POST', '/agente/conversaciones', { casoId: ID_FALSO }, a.token), 404, 'caso inexistente');
    esperar(await request('POST', '/agente/conversaciones', {}, admin), 400, 'el admin sin abogado ni caso -> 400');

    console.log('\n--- Conversación sin caso ---');
    r = await conv(a.token, {});
    esperar(r, 201, 'A crea una conversación sin caso');
    const c1 = r.data && r.data.id;
    if (!c1) return;
    ok(claves(r.data) === CLAVES_CONVERSACION && r.data.titulo === 'Nueva conversación' && r.data.especialidad === null && r.data.mensajes.length === 0, `forma de la conversación (${claves(r.data)})`);
    esperar(await request('GET', `/agente/conversaciones/${c1}`, null, b.token), 404, 'B no ve la conversación de A');
    esperar(await request('PATCH', `/agente/conversaciones/${c1}`, { titulo: 'x' }, b.token), 404, 'B no la edita');
    esperar(await request('DELETE', `/agente/conversaciones/${c1}`, null, b.token), 404, 'B no la borra');
    esperar(await enviar(c1, { texto: 'hola' }, b.token), 404, 'B no envía mensajes a la conversación de A');
    esperar(await request('GET', `/agente/conversaciones/${c1}/mensajes/${ID_FALSO}`, null, a.token), 404, 'mensaje inexistente');
    esperar(await request('POST', `/agente/conversaciones/${c1}/vinculos`, { tipo: 'flujo', referenciaId: ID_FALSO }, b.token), 404, 'B no vincula en la conversación de A');
    r = await request('GET', '/agente/conversaciones', null, b.token);
    ok(r.status === 200 && Array.isArray(r.data) && !r.data.some((x) => x.id === c1), 'B no ve la conversación de A en su lista');
    esperar(await enviar(c1, { texto: '' }, a.token), 400, 'mensaje vacío');
    esperar(await enviar(c1, { texto: 'hola', huella: 'zz' }, a.token), 400, 'huella inválida');
    esperar(await enviar(c1, { texto: 'hola', documentoIds: [ID_FALSO] }, a.token), 400, 'documentos en una conversación sin caso');
    esperar(await enviar(c1, { texto: 'x'.repeat(4001) }, a.token), 413, 'texto de más de 4000 caracteres -> 413');
    r = await enviar(c1, { texto: 'x'.repeat(4001) }, a.token);
    ok(r.data && r.data.codigo === 'texto_demasiado_largo', 'código texto_demasiado_largo');
    esperar(await enviar(c1, { texto: 'x'.repeat(50000) }, a.token), 400, 'cuerpo absurdo (más de 40 000) -> 400');

    // Dato personal sin caso -> 422 con posiciones, sin el valor.
    r = await enviar(c1, { texto: 'Mi cliente Marcelina Quispe Mamani con C.I. 7654321 LP quiere divorciarse' }, a.token);
    esperar(r, 422, 'sin caso, un nombre y una C.I. -> 422');
    ok(r.data && r.data.codigo === 'riesgo_residual' && Array.isArray(r.data.riesgos) && r.data.riesgos.length > 0, 'código riesgo_residual con riesgos');
    ok(hayReal(JSON.stringify(r.data)).length === 0, 'el 422 no repite ningún dato real');
    ok(sql(`SELECT count(*) FROM ia_mensajes WHERE conversacion_id = '${c1}'`)?.[0]?.[0] === '0', 'el 422 no guardó nada');
    // A2: sin caso, los datos de los clientes del propio abogado y los nombres tras «mi cliente/hijo...» también bloquean.
    {
      const cli = await request('POST', '/clientes', { nombreCompleto: 'Brunhilda Mamaniquispe', telefono: '71234999' }, a.token);
      if (cli.status === 201) creados.clientes.push(cli.data.id);
      const cc = (await conv(a.token, {})).data.id;
      for (const [texto, etiqueta] of [
        ['Quiero consultar por Brunhilda Mamaniquispe sobre un divorcio', 'el nombre completo de un cliente del abogado'],
        ['Llamar al 71234999 para el divorcio', 'el teléfono de un cliente del abogado'],
        ['Mi hijo Rolando necesita asistencia familiar', 'la palabra con mayúscula tras «mi hijo»'],
        ['Mi cliente Anselmo pide la guarda de los menores', 'la palabra con mayúscula tras «mi cliente»'],
      ]) {
        r = await enviar(cc, { texto }, a.token);
        ok(r.status === 422 && r.data && r.data.codigo === 'riesgo_residual' && hayReal(JSON.stringify(r.data)).length === 0 && !JSON.stringify(r.data).toLowerCase().includes('brunhilda'), `sin caso, ${etiqueta} -> 422`);
      }
      r = await enviar(cc, { texto: 'Mi hijo menor no recibe asistencia familiar de su padre' }, a.token);
      esperar(r, 202, 'sin caso, «mi hijo menor» (palabra común en minúscula) no bloquea');
      if (r.status === 202) await esperarMensaje(cc, r.data.respuesta.id, a.token);
    }
    // Título: solo espacios se rechaza.
    esperar(await request('POST', '/agente/conversaciones', { titulo: '   ' }, a.token), 400, 'título de solo espacios al crear -> 400');
    esperar(await request('PATCH', `/agente/conversaciones/${c1}`, { titulo: '   ' }, a.token), 400, 'título de solo espacios en PATCH -> 400');

    // Texto limpio: recepcionista -> especialista de Familia.
    r = await enviar(c1, { texto: 'Mi esposo no paga la asistencia familiar de mis hijos. ¿Qué artículos de la ley aplican?' }, a.token);
    esperar(r, 202, 'texto limpio sin caso -> 202');
    ok(claves(r.data) === CLAVES_ENVIO, `forma del envío (${claves(r.data)})`);
    const envio = r.data || {};
    ok(envio.mensajeAbogado && claves(envio.mensajeAbogado) === CLAVES_MENSAJE && envio.mensajeAbogado.rol === 'abogado' && envio.mensajeAbogado.estado === 'listo', 'mensaje del abogado: listo, con la forma del contrato');
    ok(envio.respuesta && claves(envio.respuesta) === CLAVES_MENSAJE && envio.respuesta.rol === 'asistente' && envio.respuesta.estado === 'procesando' && envio.respuesta.respuesta === null, 'respuesta: procesando y sin contenido todavía');
    esperar(await enviar(c1, { texto: 'otra pregunta más' }, a.token), 429, 'otro mensaje mientras hay uno en curso -> 429');
    r = await enviar(c1, { texto: 'otra pregunta más' }, a.token);
    ok(r.data && r.data.codigo === 'mensaje_en_curso', 'código mensaje_en_curso');
    esperar(await request('DELETE', `/agente/conversaciones/${c1}`, null, a.token), 409, 'borrar con un mensaje en curso -> 409');
    const m1 = await esperarMensaje(c1, envio.respuesta.id, a.token);
    ok(!!m1 && m1.estado === 'listo' && m1.rol === 'asistente' && m1.especialidad === 'familia', `la respuesta termina lista y de Familia (${m1 && m1.estado} ${m1 && m1.errorCodigo})`);
    ok(!!m1 && !!m1.respuesta && claves(m1.respuesta) === CLAVES_RESPUESTA && typeof m1.respuesta.texto === 'string' && m1.respuesta.texto.length > 0, `forma de la respuesta (${m1 && m1.respuesta && claves(m1.respuesta)})`);
    ok(!!m1 && Array.isArray(m1.citas) && m1.citas.every((c) => claves(c) === 'articulo,cita,estado,fuente,motivo,norma'), `forma de cada cita (${m1 && m1.citas && m1.citas[0] && claves(m1.citas[0])})`);
    ok(!!m1 && m1.citas.some((c) => c.estado === 'verificada'), 'una cita del corpus (Ley 603) sale verificada');
    ok(!!m1 && m1.citas.some((c) => c.estado === 'no_verificada' && /999/.test(c.cita)), 'el Art. 999 inventado sale no_verificada');
    ok(!!m1 && m1.advertencias.length >= 1, 'hay advertencia por la cita no verificada');
    ok(!!m1 && m1.citasACuidar.length >= 1 && m1.citasACuidar.every((c) => c.estado !== 'verificada') && m1.citasACuidar.some((c) => /999/.test(c.cita)), 'citasACuidar lista solo las no verificadas (Art. 999)');
    ok(!!m1 && !/Art\. 999/.test(m1.respuesta.texto), 'el texto del especialista no se apoya en la cita no verificada');
    ok(!!m1 && m1.respuesta.accionSugerida && typeof m1.respuesta.accionSugerida.tipo === 'string', 'accionSugerida presente');
    r = await request('GET', `/agente/conversaciones/${c1}`, null, a.token);
    ok(r.status === 200 && r.data.especialidad === 'familia' && r.data.mensajes.length === 2 && r.data.mensajes[0].rol === 'abogado', 'GET: la especialidad quedó fijada y hay dos mensajes en orden');
    ok(r.data && r.data.titulo.startsWith('Mi esposo no paga'), 'el título automático sale del primer mensaje');
    r = await request('GET', '/agente/conversaciones', null, a.token);
    const fila = Array.isArray(r.data) ? r.data.find((x) => x.id === c1) : null;
    ok(!!fila && claves(fila) === CLAVES_RESUMEN && fila.procesando === false && fila.casoId === null, `lista de conversaciones (${fila && claves(fila)})`);
    r = await request('GET', `/agente/conversaciones/${c1}`, null, admin);
    esperar(r, 200, 'el admin ve la conversación de A');
    // Con la especialidad ya fijada el siguiente mensaje va directo al especialista.
    r = await enviar(c1, { texto: 'Gracias, ¿y qué documentos necesito?' }, a.token);
    esperar(r, 202, 'segundo mensaje -> 202');
    const m1b = r.data && (await esperarMensaje(c1, r.data.respuesta.id, a.token));
    ok(!!m1b && m1b.estado === 'listo' && m1b.especialidad === 'familia', 'el segundo mensaje también termina listo');
    // PATCH
    esperar(await request('PATCH', `/agente/conversaciones/${c1}`, {}, a.token), 400, 'PATCH sin cambios');
    esperar(await request('PATCH', `/agente/conversaciones/${c1}`, { especialidad: 'penal' }, a.token), 400, 'especialidad no disponible -> 400');
    r = await request('PATCH', `/agente/conversaciones/${c1}`, { titulo: 'ZZ-CHECK título' }, a.token);
    ok(r.status === 200 && r.data.titulo === 'ZZ-CHECK título', 'PATCH cambia el título');

    console.log('\n--- Enrutador: fuera de alcance ---');
    r = await conv(a.token, {});
    const c2 = r.data && r.data.id;
    r = await enviar(c2, { texto: 'Necesito defensa por un delito penal de robo agravado' }, a.token);
    esperar(r, 202, 'consulta penal -> 202');
    const m2 = r.data && (await esperarMensaje(c2, r.data.respuesta.id, a.token));
    ok(!!m2 && m2.estado === 'listo' && !!m2.respuesta && m2.respuesta.texto.includes('solo atiendo Derecho de Familia'), 'respuesta fija de fuera de alcance');
    r = await request('GET', `/agente/conversaciones/${c2}`, null, a.token);
    ok(r.data && r.data.especialidad === null, 'la conversación sigue sin especialidad');

    console.log('\n--- Conversación con caso: anonimización y rehidratación ---');
    r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK Cliente Agente' }, a.token);
    creados.clientes.push(r.data.id);
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso agente', clienteId: r.data.id }, a.token);
    esperar(r, 201, 'A crea un caso');
    const casoA = r.data && r.data.id;
    if (!casoA) return;
    casos.push(casoA);
    esperar(await conv(b.token, { casoId: casoA }), 404, 'B no crea una conversación en el caso de A');
    r = await subirArchivo(`/casos/${casoA}/documentos`, { nombre: 'demanda.txt', tipo: 'text/plain', contenido: Buffer.from(TEXTO, 'utf8') }, {}, a.token);
    esperar(r, 201, 'A sube el documento');
    const docA = r.data && r.data.id;
    ok(!!r.data && !!r.data.anonimizacion && typeof r.data.anonimizacion.automatica === 'boolean', 'el documento trae anonimizacion.automatica');
    r = await request('POST', `/casos/${casoA}/documentos/${docA}/anonimizacion`, null, a.token);
    if (r.status === 503) {
      const e = new Error('El servidor responde 503: configura ANONIMIZACION_CLAVE y reinicia el backend.');
      e.codigoSalida = 2;
      throw e;
    }
    r = await request('GET', `/casos/${casoA}/documentos/${docA}/anonimizacion`, null, a.token);
    if (r.data && r.data.estado !== 'revisado') {
      r = await request('POST', `/casos/${casoA}/documentos/${docA}/anonimizacion/revisar`, { version: r.data.version }, a.token);
    }
    r = await conv(a.token, { casoId: casoA });
    esperar(r, 201, 'A crea una conversación con caso');
    const c3 = r.data && r.data.id;
    if (!c3) return;
    ok(r.data.casoId === casoA, 'la conversación queda ligada al caso');
    const pregunta = 'Ernesto Condori Vargas no paga la asistencia familiar de sus hijos, ¿qué dice la ley?';
    r = await enviar(c3, { texto: pregunta }, a.token);
    esperar(r, 409, 'con caso, el texto cambia al anonimizar -> 409');
    ok(r.data && r.data.codigo === 'confirmar_anonimizacion' && typeof r.data.huella === 'string' && /^[0-9a-f]{64}$/.test(r.data.huella) && Array.isArray(r.data.riesgos), 'código confirmar_anonimizacion con huella y riesgos');
    ok(r.data && typeof r.data.textoAnonimo === 'string' && hayReal(r.data.textoAnonimo).length === 0, 'el textoAnonimo del 409 no trae datos reales');
    const huella = r.data && r.data.huella;
    ok(sql(`SELECT count(*) FROM ia_mensajes WHERE conversacion_id = '${c3}'`)?.[0]?.[0] === '0', 'el 409 no guardó nada');
    const mala = huella ? (huella[0] === 'a' ? 'b' : 'a') + huella.slice(1) : 'a'.repeat(64);
    r = await enviar(c3, { texto: pregunta, huella: mala }, a.token);
    ok(r.status === 409 && r.data && r.data.codigo === 'texto_cambio', `huella alterada -> 409 texto_cambio (${r.status})`);
    r = await enviar(c3, { texto: pregunta, huella, documentoIds: [docA] }, a.token);
    esperar(r, 202, 'con la huella correcta y un documento adjunto -> 202');
    const env3 = r.data;
    ok(env3 && env3.mensajeAbogado.texto === pregunta, 'el mensaje del abogado vuelve con su texto real (rehidratado)');
    const m3 = env3 && (await esperarMensaje(c3, env3.respuesta.id, a.token));
    ok(!!m3 && m3.estado === 'listo', `la respuesta con caso termina lista (${m3 && m3.estado} ${m3 && m3.errorCodigo})`);
    ok(!!m3 && !!m3.respuesta && /Ernesto/.test(m3.respuesta.texto), 'el dueño ve el nombre real en la respuesta (rehidratada)');
    ok(!!m3 && m3.respuesta.faltantes.every((f) => !/\[[A-Z_]+_\d+/.test(f)), 'sin seudónimos sin sustituir en los faltantes');
    r = await request('GET', `/agente/conversaciones/${c3}`, null, admin);
    ok(r.status === 200 && JSON.stringify(r.data).includes('Ernesto'), 'el admin también ve los datos rehidratados');
    r = await request('GET', '/agente/conversaciones?casoId=' + casoA, null, a.token);
    ok(r.status === 200 && r.data.length === 1 && r.data[0].casoCodigo && /^CASO-/.test(r.data[0].casoCodigo), 'la lista filtra por caso y trae casoCodigo');
    r = await request('GET', `/agente/conversaciones/${c3}/mensajes/${m3 && m3.id}`, null, b.token);
    esperar(r, 404, 'B no lee un mensaje de A');

    console.log('\n--- Nada real en la base ---');
    const reales = ['ernesto', 'condori', 'vargas', 'marcelina', '7654321', '5432109'];
    const filas = [
      sql(`SELECT coalesce(texto_anonimo,'') || coalesce(contenido::text,'') || coalesce(citas::text,'') FROM ia_mensajes WHERE conversacion_id IN ('${c1}','${c2}','${c3}')`),
      sql(`SELECT coalesce(contexto::text,'') || coalesce(resultado::text,'') FROM ia_tareas WHERE conversacion_id IN ('${c1}','${c2}','${c3}')`),
      sql(`SELECT concat_ws(' ', agente, resultado, proveedor, prompt_version) FROM ia_auditoria WHERE usuario_id = '${a.usuarioId}'`),
      sql(`SELECT titulo FROM ia_conversaciones WHERE id IN ('${c1}','${c2}','${c3}')`),
    ];
    ok(filas.every((f) => Array.isArray(f) && f.length > 0), 'las consultas a la base respondieron (necesita docker)');
    const hallado = filas.flat(2).filter((t) => reales.some((v) => String(t).toLowerCase().includes(v)));
    ok(hallado.length === 0, `ningún dato real en ia_mensajes, ia_tareas, ia_auditoria ni títulos (${hallado.length} filas)`);
    ok(sql(`SELECT count(*) FROM ia_tareas WHERE conversacion_id = '${c3}' AND agente IN ('recepcionista','especialista_familia')`)?.[0]?.[0] === '2', 'sin especialidad previa corrieron la recepcionista y el especialista');
    const aud = sql(`SELECT DISTINCT resultado FROM ia_auditoria WHERE usuario_id = '${a.usuarioId}'`) || [];
    const acciones = aud.map((x) => x[0]);
    ok(['crear_conversacion', 'ver_conversacion', 'enviar_mensaje', 'bloqueo_anonimizacion'].every((x) => acciones.includes(x)), `auditoría de las acciones (${acciones.join(',')})`);

    // /ia/tareas no mezcla las tareas del chat; ver_conversacion no se llena al sondear.
    r = await request('GET', `/casos/${casoA}/ia/tareas`, null, a.token);
    ok(r.status === 200 && Array.isArray(r.data) && !r.data.some((t) => t.agente === 'recepcionista' || t.agente === 'especialista_familia'), 'GET /casos/:id/ia/tareas no lista las tareas del chat');
    const tChat = sql(`SELECT id FROM ia_tareas WHERE conversacion_id = '${c3}' LIMIT 1`)?.[0]?.[0];
    if (tChat) esperar(await request('GET', `/casos/${casoA}/ia/tareas/${tChat}`, null, a.token), 404, 'GET /casos/:id/ia/tareas/:id de una tarea de chat -> 404');
    for (let i = 0; i < 4; i++) await request('GET', `/agente/conversaciones/${c1}`, null, a.token);
    ok(sql(`SELECT count(*) FROM ia_auditoria WHERE resultado = 'ver_conversacion' AND referencia_id = '${c1}' AND usuario_id = '${a.usuarioId}'`)?.[0]?.[0] === '1', 'ver_conversacion se audita una sola vez aunque se sondee');

    // M1: con caso manda el abogado actual del caso.
    sql(`UPDATE casos SET abogado_id = '${b.id}' WHERE id = '${casoA}'`);
    esperar(await request('GET', `/agente/conversaciones/${c3}`, null, a.token), 404, 'reasignado el caso, A ya no ve la conversación');
    r = await request('GET', '/agente/conversaciones', null, a.token);
    ok(r.status === 200 && !r.data.some((x) => x.id === c3), 'ni en su lista');
    esperar(await request('GET', `/agente/conversaciones/${c3}`, null, b.token), 200, 'B (nuevo abogado del caso) la ve');
    r = await request('GET', '/agente/conversaciones', null, b.token);
    ok(r.status === 200 && r.data.some((x) => x.id === c3), 'B la ve en su lista');
    sql(`UPDATE casos SET abogado_id = '${a.id}' WHERE id = '${casoA}'`);
    esperar(await request('GET', `/agente/conversaciones/${c3}`, null, a.token), 200, 'devuelto el caso, A la vuelve a ver');

    console.log('\n--- Vínculos ---');
    const flujo = sql(`INSERT INTO ia_flujos (caso_id, tipo_escrito, documento_ids, estado, creado_por_usuario_id) VALUES ('${casoA}', 'memorial', '[]', 'en_curso', '${a.usuarioId}') RETURNING id`)?.[0]?.[0];
    ok(!!flujo, 'flujo de prueba creado');
    esperar(await request('POST', `/agente/conversaciones/${c3}/vinculos`, { tipo: 'otro', referenciaId: flujo }, a.token), 400, 'tipo de vínculo inválido');
    esperar(await request('POST', `/agente/conversaciones/${c3}/vinculos`, { tipo: 'flujo', referenciaId: ID_FALSO }, a.token), 404, 'flujo inexistente -> 404');
    esperar(await request('POST', `/agente/conversaciones/${c1}/vinculos`, { tipo: 'flujo', referenciaId: flujo }, a.token), 400, 'conversación sin caso no vincula flujos');
    r = await request('POST', `/agente/conversaciones/${c3}/vinculos`, { tipo: 'flujo', referenciaId: flujo }, a.token);
    esperar(r, 201, 'A vincula el flujo');
    ok(r.data && claves(r.data) === CLAVES_MENSAJE && r.data.rol === 'accion' && r.data.referencia && r.data.referencia.tipo === 'flujo' && r.data.referencia.id === flujo && r.data.referencia.estado === 'en_curso', `mensaje de acción con su referencia (${r.data && JSON.stringify(r.data.referencia)})`);
    const rev = sql(`INSERT INTO ia_revisiones (caso_id, borrador_id, documento_id, estado, creado_por) VALUES ('${casoA}', NULL, NULL, 'en_curso', '${a.usuarioId}') RETURNING id`);
    ok(rev === null, 'una revisión sin origen no es válida (CHECK)');
    r = await request('GET', `/agente/conversaciones/${c3}`, null, a.token);
    ok(r.data && r.data.mensajes.some((m) => m.rol === 'accion'), 'el vínculo aparece en la conversación');
    sql(`DELETE FROM ia_flujos WHERE id = '${flujo}'`);
    r = await request('GET', `/agente/conversaciones/${c3}`, null, a.token);
    const accion = r.data && r.data.mensajes.find((m) => m.rol === 'accion');
    ok(!!accion && accion.referencia.estado === 'eliminado', 'si el recurso se borra, el estado es «eliminado»');

    // 13: una admisión ya confirmada (un caso normal del mismo abogado) también se puede vincular.
    r = await request('POST', `/agente/conversaciones/${c3}/vinculos`, { tipo: 'admision', referenciaId: casoA }, a.token);
    ok(r.status === 201 && r.data.referencia && r.data.referencia.tipo === 'admision' && r.data.referencia.id === casoA, `vincular el caso ya confirmado de una admisión (${r.status})`);
    esperar(await request('POST', `/agente/conversaciones/${c3}/vinculos`, { tipo: 'admision', referenciaId: ID_FALSO }, a.token), 404, 'admisión inexistente -> 404');
    console.log('\n--- Requisitos del escrito ---');
    esperar(await request('GET', `/agente/casos/${casoA}/requisitos`, null, a.token), 400, 'sin tipoEscrito');
    esperar(await request('GET', `/agente/casos/${casoA}/requisitos?tipoEscrito=poema`, null, a.token), 400, 'tipoEscrito inválido');
    esperar(await request('GET', `/agente/casos/${casoA}/requisitos?tipoEscrito=memorial`, null, b.token), 404, 'B no ve los requisitos del caso de A');
    r = await request('GET', `/agente/casos/${casoA}/requisitos?tipoEscrito=memorial`, null, a.token);
    esperar(r, 200, 'A pide los requisitos de un memorial');
    ok(claves(r.data) === CLAVES_REQUISITOS && r.data.tipoEscrito === 'memorial', `forma de los requisitos (${claves(r.data)})`);
    ok(r.data && r.data.faltantes.every((f) => claves(f) === 'campo,gravedad,mensaje' && ['bloquea', 'aviso'].includes(f.gravedad)), 'forma de cada faltante');
    ok(r.data && r.data.listo === false && r.data.faltantes.some((f) => f.campo === 'juzgado' && f.gravedad === 'bloquea') && r.data.faltantes.some((f) => f.campo === 'nurej' && f.gravedad === 'bloquea'), 'sin juzgado ni NUREJ: no está listo');
    r = await request('GET', `/agente/casos/${casoA}/requisitos?tipoEscrito=demanda`, null, a.token);
    ok(r.data && !r.data.faltantes.some((f) => f.campo === 'nurej'), 'una demanda no exige NUREJ');
    esperar(await request('PUT', `/casos/${casoA}`, { juzgado: 'Juzgado Público de Familia Nº 3 de La Paz', nurej: '12345678' }, a.token), 200, 'A completa juzgado y NUREJ');
    r = await request('GET', `/agente/casos/${casoA}/requisitos?tipoEscrito=memorial`, null, a.token);
    ok(r.data && r.data.listo === true && r.data.documentosRevisados.length === 1 && !r.data.faltantes.some((f) => f.gravedad === 'bloquea'), `con juzgado, NUREJ y un documento revisado: listo (${r.data && r.data.faltantes.map((f) => f.campo)})`);

    console.log('\n--- Escenarios del proveedor falso ---');
    r = await conv(a.token, {});
    const c4 = r.data && r.data.id;
    r = await enviar(c4, { texto: 'Consulta de familia sobre divorcio, ¿cómo procedo?' }, a.token, 'fallo');
    esperar(r, 202, 'escenario fallo -> 202');
    const m4 = r.data && (await esperarMensaje(c4, r.data.respuesta.id, a.token, 90000));
    ok(!!m4 && m4.estado === 'fallido' && !!m4.errorCodigo, `el escenario fallo deja el mensaje fallido con código (${m4 && m4.estado} ${m4 && m4.errorCodigo})`);
    r = await conv(a.token, {});
    const c5 = r.data && r.data.id;
    r = await enviar(c5, { texto: 'Consulta de familia sobre divorcio, ¿cómo procedo?' }, a.token, 'inventa');
    const m5 = r.data && (await esperarMensaje(c5, r.data.respuesta.id, a.token));
    ok(!!m5 && (m5.estado === 'fallido' || (m5.estado === 'listo' && m5.advertencias.length >= 1)), `el seudónimo inventado no se rehidrata: falla o trae advertencia (${m5 && m5.estado})`);
    ok(!m5 || !m5.respuesta || !/PERSONA_999999/.test(m5.respuesta.texto) || m5.advertencias.length >= 1, 'si queda sin sustituir, hay advertencia');

    console.log('\n--- Límite por hora ---');
    r = await conv(a.token, {});
    const c6 = r.data && r.data.id;
    if (c6) {
      sql(`INSERT INTO ia_mensajes (conversacion_id, rol, texto_anonimo, estado, creado_por_usuario_id) SELECT '${c3}', 'abogado', 'ZZ-CHECK relleno', 'listo', '${a.usuarioId}' FROM generate_series(1, 60)`);
      r = await enviar(c6, { texto: 'Consulta de familia sobre divorcio' }, a.token);
      ok(r.status === 429 && r.data && r.data.codigo === 'demasiados_mensajes', `60 mensajes en una hora -> 429 demasiados_mensajes (${r.status})`);
      sql(`DELETE FROM ia_mensajes WHERE texto_anonimo = 'ZZ-CHECK relleno' AND conversacion_id = '${c3}'`);
    }

    console.log('\n--- Borrado en cascada ---');
    ok(Number(sql(`SELECT count(*) FROM ia_tareas WHERE conversacion_id = '${c3}'`)?.[0]?.[0]) > 0, 'la conversación 3 tiene tareas');
    esperar(await request('DELETE', `/agente/conversaciones/${c3}`, null, b.token), 404, 'B no borra la conversación de A');
    r = await request('DELETE', `/agente/conversaciones/${c3}`, null, a.token);
    ok(r.status === 200 && typeof r.data.message === 'string', `A borra la conversación (${r.status})`);
    ok(sql(`SELECT count(*) FROM ia_mensajes WHERE conversacion_id = '${c3}'`)?.[0]?.[0] === '0' && sql(`SELECT count(*) FROM ia_tareas WHERE conversacion_id = '${c3}'`)?.[0]?.[0] === '0', 'se borraron sus mensajes y sus tareas');
    esperar(await request('GET', `/agente/conversaciones/${c3}`, null, a.token), 404, 'ya no existe');
    ok(sql(`SELECT count(*) FROM ia_auditoria WHERE resultado = 'borrar_conversacion' AND usuario_id = '${a.usuarioId}'`)?.[0]?.[0] === '1', 'la auditoría de borrar_conversacion sobrevive');

    console.log('\n--- Admin ---');
    r = await request('POST', '/agente/conversaciones', { abogadoId: a.id }, admin);
    esperar(r, 201, 'el admin crea una conversación para un abogado');
    if (r.data) convs.push(r.data.id);
    esperar(await request('POST', '/agente/conversaciones', { abogadoId: ID_FALSO }, admin), 404, 'abogado inexistente');
  } finally {
    // Las conversaciones y la auditoría de los abogados de prueba se borran antes de limpiar a los abogados.
    const ids = convs.map((c) => `'${c}'`).join(',');
    if (ids) sql(`DELETE FROM ia_conversaciones WHERE id IN (${ids})`);
    sql(`DELETE FROM ia_conversaciones WHERE abogado_id IN ('${a.id}','${b.id}')`);
    if (casos.length > 0) sql(`DELETE FROM ia_auditoria WHERE caso_id IN (${casos.map((c) => `'${c}'`).join(',')})`);
    sql(`DELETE FROM ia_auditoria WHERE usuario_id IN ('${a.usuarioId}','${b.usuarioId}')`);
  }
});
