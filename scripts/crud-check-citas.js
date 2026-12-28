/**
 * scripts/crud-check-citas.js
 * Verifica citas y reportes: CRUD, roles y aislamiento entre dos abogados.
 * Crea registros temporales "ZZ-CHECK ..." y los elimina al terminar.
 * Requiere catálogos cargados (scripts/seed-dev.js) y el backend corriendo.
 * Uso: node scripts/crud-check-citas.js
 */
const { execFileSync } = require('child_process');
const { request, ok, esperar, incluye, crearAbogado, ejecutar } = require('./lib/comun');

/** Primer día hábil a partir de dentro de una semana (YYYY-MM-DD). */
function diaHabil() {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().split('T')[0];
}

async function primero(ruta, token) {
  const r = await request('GET', ruta, null, token);
  if (!Array.isArray(r.data) || r.data.length === 0) throw new Error(`Sin datos en ${ruta}: ejecute el seed`);
  return r.data[0];
}

const psql = (q) =>
  execFileSync('docker', ['exec', 'bufete-postgres', 'psql', '-U', 'postgres', '-d', process.env.DB_DATABASE || 'bufete_genesis', '-c', q], { stdio: 'ignore' });

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const area = await primero('/areas-derecho', admin);
  const tipoCita = await primero('/tipos-cita', admin);

  let r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK cliente citas' }, a.token);
  const clienteId = r.data && r.data.id;
  if (!clienteId) throw new Error(`No se pudo crear el cliente (${r.status})`);
  creados.clientes.push(clienteId);

  console.log('\n--- /citas: altas ---');
  const nueva = {
    clienteId,
    areaDerechoId: area.id,
    tipoCitaId: tipoCita.id,
    fecha: diaHabil(),
    hora: '09:00',
  };
  esperar(await request('POST', '/citas', nueva, b.token), 404, 'B agenda con el cliente de A');
  esperar(await request('POST', '/citas', { ...nueva, abogadoId: a.id }, admin), 403, 'el admin no agenda citas');
  esperar(await request('GET', '/citas', null, admin), 403, 'ni las ve');
  esperar(await request('POST', '/citas', { ...nueva, urgencia: 'alta' }, a.token), 400, 'urgencia ya no se acepta');
  esperar(await request('POST', '/citas', { ...nueva, tipoCasoId: area.id }, a.token), 400, 'tipoCasoId ya no se acepta');
  esperar(await request('POST', '/citas', { ...nueva, oficinaId: area.id }, a.token), 400, 'oficinaId ya no se acepta');
  r = await request('POST', '/citas', { ...nueva, abogadoId: b.id }, a.token);
  esperar(r, 201, 'A crea una cita');
  const citaId = r.data && r.data.id;
  if (!citaId) return;
  ok(r.data.abogadoId === a.id, 'la cita queda a nombre de A aunque el cuerpo diga B');
  ok(!JSON.stringify(r.data).includes('"password"'), 'la respuesta no incluye contraseñas');

  console.log('\n--- /citas: aislamiento ---');
  const base = `/citas/${citaId}`;
  r = await request('GET', '/citas', null, b.token);
  ok(r.status === 200 && !incluye(r, citaId), 'B no ve la cita en la lista');
  r = await request('GET', `/citas?abogadoId=${a.id}`, null, b.token);
  ok(r.status === 200 && !incluye(r, citaId), 'filtrar por el abogado A no le sirve a B');
  esperar(await request('GET', `/citas/abogado/${a.id}`, null, b.token), 404, 'B pide las citas del abogado A');
  esperar(await request('GET', `/citas/cliente/${clienteId}`, null, b.token), 404, 'B pide las citas del cliente de A');
  esperar(await request('GET', base, null, b.token), 404, 'B abre la cita de A');
  esperar(await request('PUT', base, { descripcion: 'ZZ robada' }, b.token), 404, 'B edita la cita de A');
  esperar(await request('PATCH', `${base}/estado`, { estado: 'cancelada' }, b.token), 404, 'B cambia el estado');
  esperar(await request('DELETE', base, null, b.token), 404, 'B cancela la cita de A');
  esperar(await request('GET', `/abogados/${a.id}`, null, b.token), 404, 'B no ve la ficha de A');
  esperar(await request('GET', base), 401, 'sin token');

  console.log('\n--- /citas: el propio abogado ---');
  r = await request('GET', base, null, a.token);
  ok(r.status === 200 && r.data.estado === 'pendiente', 'A ve su cita intacta');
  r = await request('PUT', base, { descripcion: 'ZZ-CHECK editada' }, a.token);
  ok(r.status === 200 && r.data.descripcion === 'ZZ-CHECK editada', 'A edita su cita');
  ok(r.data && r.data.fecha === nueva.fecha, `editar no cambia la fecha (${r.data && r.data.fecha} = ${nueva.fecha})`);
  r = await request('PUT', base, { fecha: nueva.fecha, hora: nueva.hora }, a.token);
  ok(r.status === 200 && r.data.fecha === nueva.fecha, 'reenviar la misma fecha la conserva tal cual (YYYY-MM-DD)');
  esperar(await request('PUT', base, { abogadoId: b.id }, a.token), 400, 'A intenta pasar la cita a B');
  r = await request('GET', `/citas/abogado/${a.id}`, null, a.token);
  ok(incluye(r, citaId), 'A la ve en sus citas por abogado');
  esperar(await request('PATCH', `${base}/estado`, { estado: 'confirmada' }, a.token), 200, 'A confirma');

  console.log('\n--- /citas: cada cita dura 60 minutos (choque por rango) ---');
  esperar(await request('POST', '/citas', { ...nueva, hora: '09:30' }, a.token), 409, '09:30 choca con la cita de las 09:00');
  esperar(await request('POST', '/citas', { ...nueva, hora: '08:30' }, a.token), 409, '08:30 choca con la cita de las 09:00');
  r = await request('POST', '/citas', { ...nueva, hora: '10:00' }, a.token);
  esperar(r, 201, '10:00 no choca (la de las 09:00 termina a las 10:00)');
  const segundaId = r.data && r.data.id;
  if (segundaId) {
    esperar(await request('PUT', `/citas/${segundaId}`, { hora: '09:30' }, a.token), 409, 'editar la hora a 09:30 choca por rango');
    esperar(await request('PUT', `/citas/${segundaId}`, { hora: '11:00' }, a.token), 200, 'editar a una hora libre funciona');
  }
  r = await request('POST', '/citas', { ...nueva, hora: '08:00' }, a.token);
  esperar(r, 201, '08:00 no choca (termina a las 09:00)');
  if (r.data && r.data.id) esperar(await request('DELETE', `/citas/${r.data.id}`, null, a.token), 200, 'se cancela la de las 08:00');

  console.log('\n--- /citas: editar valida la fecha como crear ---');
  esperar(await request('PUT', base, { fecha: '2020-01-06' }, a.token), 400, 'editar a una fecha pasada');
  esperar(await request('PUT', base, { fecha: '2999-01-04' }, a.token), 400, 'editar a más de 60 días');
  esperar(await request('PUT', base, { fecha: '2027-02-31' }, a.token), 400, 'editar a una fecha que no existe');
  r = await request('GET', base, null, a.token);
  ok(r.status === 200 && r.data.fecha === nueva.fecha && r.data.hora.startsWith('09:00'), 'la cita sigue en su fecha y hora originales');
  if (segundaId) await request('DELETE', `/citas/${segundaId}`, null, a.token);

  console.log('\n--- /reportes ---');
  const [anio, mes] = nueva.fecha.split('-').map(Number);
  const estadisticas = `/reportes/estadisticas-mes?mes=${mes}&anio=${anio}`;
  r = await request('GET', estadisticas, null, a.token);
  ok(r.status === 200 && r.data.totalCitas === 3, 'A solo cuenta sus citas (una vigente y dos canceladas)');
  r = await request('GET', estadisticas, null, b.token);
  ok(r.status === 200 && r.data.totalCitas === 0, 'B no cuenta las citas de A');
  esperar(await request('GET', '/reportes/abogados-mas-solicitados', null, a.token), 404, 'el ranking de abogados ya no existe');

  r = await request('DELETE', base, null, a.token);
  esperar(r, 200, 'A cancela su cita');

  console.log('\n--- la cita no cambia de abogado ---');
  r = await request('POST', '/citas', { ...nueva, hora: '11:00' }, a.token);
  esperar(r, 201, 'A agenda otra cita');
  const pendiente = `/citas/${r.data && r.data.id}`;
  esperar(await request('PUT', pendiente, { abogadoId: b.id }, a.token), 400, 'A no la pasa a B');
  esperar(await request('PUT', pendiente, { abogadoId: b.id }, admin), 403, 'el admin tampoco');
  esperar(await request('PUT', pendiente, { hora: '14:00' }, a.token), 200, 'A la reprograma');
  esperar(await request('GET', pendiente, null, b.token), 404, 'B no la ve');
  psql(`UPDATE clientes SET abogado_id = '${b.id}' WHERE id = '${clienteId}'`);
  esperar(await request('PATCH', `${base}/estado`, { estado: 'pendiente' }, a.token), 400, 'A no reactiva una cita de un cliente que ya no es suyo');
  psql(`UPDATE clientes SET abogado_id = '${a.id}' WHERE id = '${clienteId}'`);

  console.log('\n--- cita con caso ---');
  r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK cliente caso cita' }, a.token);
  const clienteCaso = r.data && r.data.id;
  if (clienteCaso) {
    creados.clientes.push(clienteCaso);
    r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso cita', clienteId: clienteCaso }, a.token);
    const casoDeA = r.data && r.data.id;
    r = await request('POST', '/citas', { ...nueva, clienteId: clienteCaso, hora: '15:00', casoId: casoDeA }, a.token);
    ok(r.status === 201 && r.data.casoId === casoDeA, `cita ligada a un caso de A (${r.status})`);
  }
});
