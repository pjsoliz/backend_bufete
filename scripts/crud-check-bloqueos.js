/**
 * scripts/crud-check-bloqueos.js
 * Verifica los bloqueos de horario del abogado: alta, listado por rango, aislamiento entre dos abogados,
 * conflicto con citas (409 bloqueo_con_citas / forzar) y rechazo de citas en horario bloqueado.
 * Crea registros temporales "ZZ-CHECK ..." y los elimina al terminar (los bloqueos caen con el abogado).
 * Requiere catálogos cargados (scripts/seed-dev.js) y el backend corriendo.
 * Uso: node scripts/crud-check-bloqueos.js
 */
const { request, ok, esperar, incluye, crearAbogado, ejecutar } = require('./lib/comun');

/** Primer día hábil a partir de hoy + `desde` días (YYYY-MM-DD). */
function diaHabil(desde) {
  const d = new Date(Date.now() + desde * 24 * 60 * 60 * 1000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().split('T')[0];
}

function sumarDias(fecha, n) {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + n * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
}

async function primero(ruta, token) {
  const r = await request('GET', ruta, null, token);
  if (!Array.isArray(r.data) || r.data.length === 0) throw new Error(`Sin datos en ${ruta}: ejecute el seed`);
  return r.data[0];
}

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const tipoCaso = await primero('/tipos-caso', admin);
  const tipoCita = await primero('/tipos-cita', admin);
  const oficina = await primero('/oficinas', admin);

  let r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK cliente bloqueos' }, a.token);
  const clienteId = r.data && r.data.id;
  if (!clienteId) throw new Error(`No se pudo crear el cliente (${r.status})`);
  creados.clientes.push(clienteId);

  const d1 = diaHabil(10);
  const d2 = diaHabil(Math.round((Date.parse(`${d1}T00:00:00Z`) - Date.now()) / 86400000) + 2);
  const cita = (fecha, hora) => ({
    clienteId,
    areaDerechoId: tipoCaso.areaDerechoId,
    tipoCasoId: tipoCaso.id,
    tipoCitaId: tipoCita.id,
    oficinaId: oficina.id,
    fecha,
    hora,
  });

  console.log('\n--- altas ---');
  r = await request('POST', '/bloqueos', { fechaInicio: d1, fechaFin: d1, motivo: 'ZZ-CHECK dia completo' }, a.token);
  esperar(r, 201, 'A bloquea un día completo');
  const dia = r.data;
  ok(dia && dia.todoElDia === true && dia.horaInicio === null && dia.horaFin === null, 'todoElDia sin horas');
  ok(dia && dia.abogadoId === a.id && dia.fechaInicio === d1 && dia.fechaFin === d1, 'forma: abogado y fechas YYYY-MM-DD');
  r = await request('POST', '/bloqueos', { fechaInicio: d2, fechaFin: d2, horaInicio: '10:00', horaFin: '12:00' }, a.token);
  esperar(r, 201, 'A bloquea de 10:00 a 12:00');
  const horas = r.data;
  ok(horas && horas.todoElDia === false && horas.horaInicio === '10:00' && horas.horaFin === '12:00', 'horas en formato HH:mm');
  ok(horas && horas.motivo === null, 'motivo opcional');
  if (!dia || !horas) return;

  console.log('\n--- validaciones ---');
  const hoy = sumarDias(new Date().toISOString().split('T')[0], 0);
  esperar(await request('POST', '/bloqueos', { fechaInicio: d1, fechaFin: d1 }, admin), 400, 'el admin sin abogadoId');
  esperar(await request('POST', '/bloqueos', { fechaInicio: sumarDias(hoy, -5), fechaFin: sumarDias(hoy, 3) }, a.token), 400, 'fecha pasada');
  esperar(await request('POST', '/bloqueos', { fechaInicio: sumarDias(d1, 30), fechaFin: sumarDias(d1, 29) }, a.token), 400, 'fin anterior al inicio');
  esperar(await request('POST', '/bloqueos', { fechaInicio: d1, fechaFin: sumarDias(d1, 90) }, a.token), 400, 'rango de más de 90 días');
  esperar(await request('POST', '/bloqueos', { fechaInicio: '2099-02-31', fechaFin: '2099-02-31' }, a.token), 400, 'fecha inexistente');
  esperar(await request('POST', '/bloqueos', { fechaInicio: sumarDias(d1, 40), fechaFin: sumarDias(d1, 40), horaInicio: '10:00' }, a.token), 400, 'solo una hora');
  esperar(await request('POST', '/bloqueos', { fechaInicio: sumarDias(d1, 40), fechaFin: sumarDias(d1, 40), horaInicio: '12:00', horaFin: '10:00' }, a.token), 400, 'fin de hora anterior al inicio');
  esperar(await request('POST', '/bloqueos', { fechaInicio: sumarDias(d1, 40), fechaFin: sumarDias(d1, 40), motivo: 'x'.repeat(121) }, a.token), 400, 'motivo de más de 120');
  esperar(await request('GET', `/bloqueos?desde=${hoy}&hasta=${sumarDias(hoy, 401)}`, null, a.token), 400, 'consulta de más de 400 días');
  esperar(await request('GET', `/bloqueos?desde=${d2}&hasta=${d1}`, null, a.token), 400, 'hasta anterior a desde');

  console.log('\n--- listado y aislamiento ---');
  const rango = `desde=${d1}&hasta=${d2}`;
  r = await request('GET', `/bloqueos?${rango}`, null, a.token);
  ok(r.status === 200 && incluye(r, dia.id) && incluye(r, horas.id), 'A ve sus dos bloqueos en el rango');
  r = await request('GET', `/bloqueos?desde=${sumarDias(d2, 1)}&hasta=${sumarDias(d2, 5)}`, null, a.token);
  ok(r.status === 200 && !incluye(r, dia.id) && !incluye(r, horas.id), 'fuera del rango no aparecen');
  r = await request('GET', `/bloqueos?${rango}`, null, b.token);
  ok(r.status === 200 && !incluye(r, dia.id), 'B no ve los de A');
  r = await request('GET', `/bloqueos?${rango}&abogadoId=${a.id}`, null, b.token);
  ok(r.status === 200 && !incluye(r, dia.id), 'B no los ve filtrando por el abogado A');
  r = await request('GET', `/bloqueos?${rango}&abogadoId=${a.id}`, null, admin);
  ok(r.status === 200 && incluye(r, dia.id) && r.data.every((x) => x.abogadoId === a.id), 'el admin filtra por abogadoId');
  esperar(await request('DELETE', `/bloqueos/${dia.id}`, null, b.token), 404, 'B borra un bloqueo de A');
  esperar(await request('DELETE', '/bloqueos/no-es-uuid', null, a.token), 400, 'id no UUID');
  esperar(await request('GET', `/bloqueos?${rango}`), 401, 'sin token');

  console.log('\n--- citas y bloqueos ---');
  r = await request('POST', '/citas', cita(d1, '09:00'), a.token);
  ok(r.status === 409 && r.data && r.data.codigo === 'horario_bloqueado', `cita en un día bloqueado (${r.status})`);
  ok(r.data && /bloque/.test(r.data.message) && r.data.message.includes('ZZ-CHECK dia completo'), 'el mensaje incluye el motivo');
  r = await request('POST', '/citas', cita(d2, '10:00'), a.token);
  ok(r.status === 409 && r.data && r.data.codigo === 'horario_bloqueado', `cita a la hora de inicio del bloqueo (${r.status})`);
  r = await request('POST', '/citas', cita(d2, '11:30'), a.token);
  ok(r.status === 409 && r.data && r.data.codigo === 'horario_bloqueado', `cita dentro de las horas bloqueadas (${r.status})`);
  r = await request('POST', '/citas', cita(d2, '12:00'), a.token);
  esperar(r, 201, 'cita justo a la hora de fin (no bloqueada)');
  r = await request('POST', '/citas', cita(d2, '09:00'), a.token);
  esperar(r, 201, 'cita antes del bloqueo');
  const citaLibre = r.data && r.data.id;
  if (citaLibre) {
    r = await request('PUT', `/citas/${citaLibre}`, { fecha: d1 }, a.token);
    ok(r.status === 409 && r.data && r.data.codigo === 'horario_bloqueado', `mover una cita a un día bloqueado (${r.status})`);
    r = await request('PUT', `/citas/${citaLibre}`, { hora: '10:30' }, a.token);
    ok(r.status === 409 && r.data && r.data.codigo === 'horario_bloqueado', `cambiar la hora a una bloqueada (${r.status})`);
  }

  console.log('\n--- bloqueo sobre citas existentes ---');
  const solapado = { fechaInicio: d2, fechaFin: d2, horaInicio: '08:30', horaFin: '09:30', motivo: 'ZZ-CHECK con citas' };
  r = await request('POST', '/bloqueos', solapado, a.token);
  ok(r.status === 409 && r.data && r.data.codigo === 'bloqueo_con_citas', `409 bloqueo_con_citas (${r.status})`);
  const c = r.data && r.data.citas;
  ok(Array.isArray(c) && c.length === 1 && c[0].id === citaLibre && c[0].fecha === d2 && c[0].hora === '09:00', 'lista la cita en conflicto');
  ok(Array.isArray(c) && c[0] && c[0].cliente === 'ZZ-CHECK cliente bloqueos', 'con el nombre del cliente');
  r = await request('POST', '/bloqueos', { ...solapado, forzar: true }, a.token);
  esperar(r, 201, 'con forzar se crea igual');
  if (citaLibre) {
    r = await request('GET', `/citas/${citaLibre}`, null, a.token);
    ok(r.status === 200 && r.data.estado === 'pendiente', 'la cita no se toca');
    r = await request('PUT', `/citas/${citaLibre}`, { descripcion: 'ZZ-CHECK editada dentro del bloqueo' }, a.token);
    ok(r.status === 200, `se puede editar una cita que quedó dentro de un bloqueo forzado (${r.status})`);
    r = await request('PUT', `/citas/${citaLibre}`, { fecha: d2, hora: '09:00' }, a.token);
    ok(r.status === 200, `reenviar la misma fecha y hora no revalida el bloqueo (${r.status})`);
    esperar(await request('DELETE', `/citas/${citaLibre}`, null, a.token), 200, 'A cancela esa cita');
    r = await request('PATCH', `/citas/${citaLibre}/estado`, { estado: 'pendiente' }, a.token);
    ok(r.status === 409 && r.data && r.data.codigo === 'horario_bloqueado' && /reactivar/.test(r.data.message), `reactivarla sí aplica el bloqueo (${r.status})`);
  }

  console.log('\n--- borrar ---');
  esperar(await request('DELETE', `/bloqueos/${dia.id}`, null, a.token), 204, 'A borra su bloqueo');
  esperar(await request('DELETE', `/bloqueos/${dia.id}`, null, a.token), 404, 'borrarlo otra vez');
  r = await request('POST', '/citas', cita(d1, '09:00'), a.token);
  esperar(r, 201, 'tras borrar el bloqueo la cita se puede agendar');

  console.log('\n--- el admin ---');
  r = await request('POST', '/bloqueos', { fechaInicio: sumarDias(d1, 35), fechaFin: sumarDias(d1, 36), abogadoId: b.id }, admin);
  esperar(r, 201, 'el admin bloquea la agenda de B');
  ok(r.data && r.data.abogadoId === b.id, 'queda a nombre de B');
  const deB = r.data && r.data.id;
  r = await request('GET', `/bloqueos?desde=${sumarDias(d1, 35)}&hasta=${sumarDias(d1, 36)}`, null, b.token);
  ok(r.status === 200 && incluye(r, deB), 'B lo ve');
  if (deB) esperar(await request('DELETE', `/bloqueos/${deB}`, null, admin), 204, 'el admin lo borra');
});
