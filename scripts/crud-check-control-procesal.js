/**
 * scripts/crud-check-control-procesal.js
 * Verifica el control procesal: avanzar etapa, saltos (omitida), no retroceder (avanzar y PUT), alcance por abogado,
 * caso cerrado, fecha futura, forma de GET /casos/:id/control-procesal y actuaciones con ámbito.
 * Crea registros "ZZ-CHECK ..." y los elimina al terminar.
 * Uso (con el backend corriendo): node scripts/crud-check-control-procesal.js
 */
const { execFileSync } = require('child_process');
const { request, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const ETAPAS = [
  'inicio', 'demanda_presentada', 'admision', 'citacion', 'contestacion', 'audiencia_preliminar',
  'audiencia_complementaria', 'sentencia', 'apelacion', 'ejecucion', 'archivo',
];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);

  let r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK cliente procesal' }, a.token);
  esperar(r, 201, 'A crea un cliente');
  const clienteId = r.data && r.data.id;
  if (!clienteId) return;
  creados.clientes.push(clienteId);

  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso procesal', clienteId, fechaInicio: '2020-01-01' }, a.token);
  esperar(r, 201, 'A crea un caso');
  const casoId = r.data && r.data.id;
  if (!casoId) return;
  const base = `/casos/${casoId}`;
  const cp = `${base}/control-procesal`;
  ok(r.data.etapaProcesal === 'inicio', 'el caso nuevo empieza en inicio');

  console.log('\n--- forma de control-procesal ---');
  r = await request('GET', cp, null, a.token);
  esperar(r, 200, 'A lee el control procesal');
  const d = r.data || {};
  ok(d.casoId === casoId && typeof d.estado === 'string' && d.etapaActual === 'inicio', 'casoId, estado y etapaActual');
  ok(d.siguiente && d.siguiente.clave === 'demanda_presentada' && d.siguiente.nombre === 'Demanda presentada', 'siguiente = demanda_presentada');
  ok(Array.isArray(d.etapas) && d.etapas.map((e) => e.clave).join() === ETAPAS.join(), 'las 11 etapas en orden');
  const e0 = d.etapas && d.etapas[0];
  ok(e0 && e0.nombre === 'Recepción en despacho' && e0.orden === 1 && e0.estado === 'actual' && FECHA.test(e0.fechaInicio) && e0.fechaFin === null && typeof e0.dias === 'number', 'forma de una etapa actual');
  ok(d.etapas && d.etapas.slice(1).every((e) => e.estado === 'pendiente' && e.fechaInicio === null && e.dias === null), 'las demás están pendientes');
  const act0 = d.actuaciones && d.actuaciones[0];
  ok(act0 && ['id', 'tipo', 'titulo', 'descripcion', 'ambito', 'fecha', 'etapa', 'usuario', 'createdAt'].every((k) => k in act0) && FECHA.test(act0.fecha), 'forma de una actuación');
  ok(d.resumen && ['diasTotales', 'diasEnEtapaActual', 'actuacionesJuzgado', 'actuacionesDespacho', 'ultimaActuacion'].every((k) => k in d.resumen), 'forma del resumen');

  console.log('\n--- aislamiento y ids ---');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ-CHECK ajena' }, b.token), 404, 'B añade una actuación al caso de A');
  esperar(await request('GET', '/casos/no-es-uuid/control-procesal', null, a.token), 400, 'id que no es UUID (control-procesal)');
  esperar(await request('GET', '/casos/no-es-uuid', null, a.token), 400, 'id que no es UUID (detalle)');
  esperar(await request('POST', '/casos/no-es-uuid/etapa/avanzar', { etapa: 'citacion' }, a.token), 400, 'id que no es UUID (avanzar)');
  r = await request('POST', '/admisiones', {}, a.token);
  if (r.status === 201 && r.data) {
    const adm = r.data.id;
    esperar(await request('GET', `/casos/${adm}/control-procesal`, null, a.token), 404, 'control-procesal de una admisión');
    esperar(await request('POST', `/casos/${adm}/etapa/avanzar`, { etapa: 'citacion' }, a.token), 404, 'avanzar una admisión');
    await request('DELETE', `/admisiones/${adm}`, null, a.token);
  } else {
    ok(false, `crear una admisión (obtenido ${r.status})`);
  }
  esperar(await request('GET', cp, null, b.token), 404, 'B lee el control procesal de A');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'citacion' }, b.token), 404, 'B avanza el caso de A');
  esperar(await request('GET', cp, null, admin), 403, 'el admin no lo lee');
  esperar(await request('GET', cp), 401, 'sin token');

  console.log('\n--- avanzar ---');
  r = await request('POST', `${base}/etapa/avanzar`, { etapa: 'demanda_presentada', nota: 'ZZ-CHECK presentada', fecha: '2020-01-10' }, a.token);
  esperar(r, 201, 'avanza a la siguiente etapa');
  ok(r.data && r.data.etapaActual === 'demanda_presentada' && r.data.siguiente && r.data.siguiente.clave === 'admision', 'etapaActual y siguiente actualizadas');
  ok(r.data && r.data.etapas[0].estado === 'completada' && r.data.etapas[1].estado === 'actual', 'la anterior queda completada y la nueva actual');
  const cambio = r.data && r.data.actuaciones.find((x) => x.tipo === 'cambio_etapa');
  ok(cambio && cambio.ambito === 'juzgado' && cambio.etapa === 'demanda_presentada' && cambio.descripcion === 'ZZ-CHECK presentada'
    && cambio.titulo === 'Etapa: Recepción en despacho → Demanda presentada', 'actuación cambio_etapa del juzgado');

  r = await request('POST', `${base}/etapa/avanzar`, { etapa: 'contestacion', fecha: '2020-01-15' }, a.token);
  esperar(r, 201, 'salta admisión y citación con fecha pasada');
  const et = (clave) => (r.data ? r.data.etapas.find((e) => e.clave === clave) : {});
  ok(et('admision').estado === 'omitida' && et('citacion').estado === 'omitida', 'las saltadas salen omitida');
  ok(et('demanda_presentada').estado === 'completada' && et('demanda_presentada').fechaFin === '2020-01-15' && typeof et('demanda_presentada').dias === 'number', 'completada con fechaFin y días');
  ok(et('contestacion').estado === 'actual' && et('contestacion').fechaInicio === '2020-01-15' && r.data.resumen.diasEnEtapaActual > 1000, 'la actual empieza en la fecha indicada');
  ok(r.data.resumen.actuacionesJuzgado >= 2 && r.data.resumen.ultimaActuacion !== null, 'resumen cuenta actos del juzgado');

  console.log('\n--- no retroceder ---');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'citacion' }, a.token), 400, 'avanzar a una etapa anterior');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'contestacion' }, a.token), 400, 'avanzar a la misma etapa');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'inexistente' }, a.token), 400, 'etapa inexistente');
  r = await request('PUT', base, { etapaProcesal: 'admision' }, a.token);
  esperar(r, 400, 'PUT con etapa anterior');
  ok(r.data && r.data.message === 'La etapa procesal solo puede avanzar', 'mensaje del PUT');
  esperar(await request('PUT', base, { etapaProcesal: 'contestacion' }, a.token), 200, 'PUT con la misma etapa');
  esperar(await request('PUT', base, { etapaProcesal: 'audiencia_preliminar' }, a.token), 200, 'PUT con etapa posterior');
  r = await request('GET', cp, null, a.token);
  ok(r.data && r.data.etapaActual === 'audiencia_preliminar' && r.data.etapas.find((e) => e.clave === 'audiencia_preliminar').estado === 'actual', 'el PUT que avanza queda en la línea de tiempo');

  console.log('\n--- fechas del avance ---');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'sentencia', fecha: '2019-12-31' }, a.token), 400, 'fecha anterior al inicio del caso');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'sentencia', fecha: '2020-01-10' }, a.token), 400, 'fecha anterior al último cambio de etapa');

  console.log('\n--- fecha futura ---');
  const futura = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'sentencia', fecha: futura }, a.token), 400, 'fecha futura');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'sentencia', fecha: '2020-13-45' }, a.token), 400, 'fecha imposible');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'sentencia', nota: 'x'.repeat(1001) }, a.token), 400, 'nota de más de 1000 caracteres');

  console.log('\n--- actuaciones con ámbito ---');
  r = await request('POST', `${base}/actuaciones`, { tipo: 'audiencia', titulo: 'ZZ-CHECK audiencia', ambito: 'juzgado', fecha: '2021-05-04' }, a.token);
  esperar(r, 201, 'actuación del juzgado con fecha');
  ok(r.data && r.data.ambito === 'juzgado' && r.data.fecha === '2021-05-04' && r.data.etapa === 'audiencia_preliminar', 'el servidor pone la etapa actual');
  r = await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ-CHECK interna' }, a.token);
  ok(r.status === 201 && r.data.ambito === 'despacho' && r.data.fecha === null, 'por defecto: despacho y sin fecha');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'cambio_etapa', titulo: 'ZZ' }, a.token), 400, 'tipo reservado del sistema');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'inventado', titulo: 'ZZ' }, a.token), 400, 'tipo no permitido');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ', fecha: '2019-01-01' }, a.token), 400, 'actuación anterior al inicio del caso');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ', descripcion: 'x'.repeat(2001) }, a.token), 400, 'descripción de más de 2000 caracteres');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ', ambito: 'otro' }, a.token), 400, 'ámbito inválido');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ', fecha: futura }, a.token), 400, 'actuación con fecha futura');
  r = await request('GET', cp, null, a.token);
  const fechas = r.data ? r.data.actuaciones.map((x) => x.fecha) : [];
  ok(fechas.length > 0 && fechas.every((f, i) => i === 0 || fechas[i - 1] <= f), 'actuaciones ordenadas por fecha ascendente');
  ok(r.data && r.data.actuaciones.some((x) => x.fecha === '2021-05-04' && x.ambito === 'juzgado' && x.usuario), 'la actuación con ámbito aparece con su usuario');

  console.log('\n--- nombre del usuario ---');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ-CHECK del admin' }, admin), 403, 'el admin no añade actuaciones');
  r = await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ-CHECK antigua' }, a.token);
  const deOtro = r.data && r.data.id;
  // Una actuación antigua, de cuando el administrador podía escribir en los casos.
  execFileSync('docker', ['exec', 'bufete-postgres', 'psql', '-U', 'postgres', '-d', process.env.DB_DATABASE || 'bufete_genesis', '-c', `UPDATE caso_actuaciones SET usuario_id = (SELECT id FROM usuarios WHERE rol = 'admin' LIMIT 1) WHERE id = '${deOtro}'`], { stdio: 'ignore' });
  r = await request('GET', cp, null, a.token);
  const vistaA = r.data ? r.data.actuaciones : [];
  ok(vistaA.some((x) => x.id === deOtro && x.usuario === 'Otro usuario del bufete'), 'A no ve el nombre del admin');
  ok(vistaA.some((x) => x.usuario === 'ZZ-CHECK usuario a'), 'A ve su propio nombre');
  ok(vistaA.every((x) => !('etapaAnterior' in x)), 'no se expone etapaAnterior');

  console.log('\n--- caso cerrado ---');
  esperar(await request('PATCH', `${base}/estado`, { estado: 'cerrado' }, a.token), 200, 'cierra el caso');
  esperar(await request('POST', `${base}/etapa/avanzar`, { etapa: 'sentencia' }, a.token), 409, 'avanzar un caso cerrado');
  esperar(await request('PUT', base, { etapaProcesal: 'apelacion' }, a.token), 409, 'PUT que avanza la etapa de un caso cerrado');
  esperar(await request('PATCH', `${base}/estado`, { estado: 'archivado', etapaProcesal: 'apelacion' }, a.token), 409, 'PATCH que avanza la etapa sin reabrir');
  esperar(await request('PUT', base, { titulo: 'ZZ-CHECK editado cerrado' }, a.token), 200, 'PUT sin avanzar etapa en un caso cerrado');
  esperar(await request('GET', cp, null, a.token), 200, 'el control procesal de un caso cerrado se lee');
  r = await request('PATCH', `${base}/estado`, { estado: 'en_proceso', etapaProcesal: 'apelacion' }, a.token);
  esperar(r, 200, 'PATCH que reabre y avanza la etapa');
  r = await request('GET', cp, null, a.token);
  ok(r.data && r.data.etapaActual === 'apelacion' && r.data.etapas.find((e) => e.clave === 'sentencia').estado === 'omitida', 'queda en apelación con sentencia omitida');
  const apel = r.data && r.data.etapas.find((e) => e.clave === 'audiencia_preliminar');
  ok(apel && apel.estado === 'completada', 'la etapa de origen queda completada');
});
