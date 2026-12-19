/**
 * scripts/crud-check-ficha.js
 * Verifica la ficha ampliada del cliente (ci, ciExtension, direccion, fechaNacimiento, estadoCivil, ocupacion, notas),
 * la lista con casosActivos / ultimaActividad / ?estado y el casoId opcional de las citas, con dos abogados.
 * Uso (con el backend corriendo): node scripts/crud-check-ficha.js
 */
const { request, subirArchivo, ok, esperar, incluye, crearAbogado, ejecutar } = require('./lib/comun');

const diaHabil = () => {
  const d = new Date(Date.now() + 5 * 86400000);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const primero = async (ruta, token) => (await request('GET', ruta, null, token)).data[0];

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const ficha = { nombreCompleto: 'ZZ-CHECK Ficha', ci: '9876543', ciExtension: 'LP', direccion: 'Calle Falsa 123', fechaNacimiento: '1985-03-20', estadoCivil: 'casado', ocupacion: 'Docente', notas: 'Nota privada' };

  console.log('\n--- Ficha del cliente ---');
  let r = await request('POST', '/clientes', ficha, a.token);
  esperar(r, 201, 'crear cliente con ficha');
  const id = r.data && r.data.id;
  if (!id) return;
  creados.clientes.push(id);
  ok(r.data.ci === '9876543' && r.data.ciExtension === 'LP' && r.data.fechaNacimiento === '1985-03-20' && r.data.estadoCivil === 'casado' && r.data.ocupacion === 'Docente' && r.data.direccion === 'Calle Falsa 123', 'la respuesta trae los campos de la ficha');
  r = await request('GET', `/clientes/${id}`, null, a.token);
  ok(r.status === 200 && r.data.notas === 'Nota privada', 'el dueño ve las notas en el detalle');
  r = await request('GET', `/clientes/${id}`, null, admin);
  ok(r.status === 200 && r.data.notas === 'Nota privada', 'el admin ve las notas');
  esperar(await request('GET', `/clientes/${id}`, null, b.token), 404, 'B no ve el cliente de A');
  r = await request('GET', '/clientes', null, a.token);
  ok(r.status === 200 && !('notas' in (r.data[0] || {})), 'la lista no trae las notas');
  esperar(await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK mal', ciExtension: 'XX' }, a.token), 400, 'extensión inválida');
  esperar(await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK mal', estadoCivil: 'raro' }, a.token), 400, 'estado civil inválido');
  esperar(await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK mal', fechaNacimiento: '2999-01-01' }, a.token), 400, 'fecha de nacimiento futura');
  esperar(await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK mal', fechaNacimiento: '1990-02-31' }, a.token), 400, 'fecha de nacimiento inexistente');
  r = await request('PUT', `/clientes/${id}`, { ocupacion: '', ciExtension: null }, a.token);
  ok(r.status === 200 && r.data.ocupacion === null && r.data.ciExtension === null, 'vaciar un campo lo deja en null');
  r = await request('GET', '/clientes?busqueda=9876543', null, a.token);
  ok(incluye(r, id), 'se busca por CI');

  console.log('\n--- Lista: actividad y filtro ---');
  r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK Inactivo' }, a.token);
  const idInactivo = r.data.id;
  creados.clientes.push(idInactivo);
  r = await request('GET', '/clientes', null, a.token);
  const c1 = r.data.find((c) => c.id === id);
  ok(c1 && c1.casosActivos === 0 && typeof c1.ultimaActividad === 'string', 'casosActivos 0 y ultimaActividad con fecha');
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso ficha', clienteId: id }, a.token);
  esperar(r, 201, 'A crea un caso del cliente');
  const casoId = r.data.id;
  r = await request('GET', '/clientes?estado=activos', null, a.token);
  ok(incluye(r, id) && !incluye(r, idInactivo), 'estado=activos: solo el que tiene caso abierto');
  ok(r.data.find((c) => c.id === id).casosActivos === 1, 'casosActivos = 1');
  r = await request('GET', '/clientes?estado=inactivos', null, a.token);
  ok(!incluye(r, id) && incluye(r, idInactivo), 'estado=inactivos: el otro');
  r = await request('GET', '/clientes', null, a.token);
  const pos = (x) => r.data.findIndex((c) => c.id === x);
  ok(pos(id) < pos(idInactivo), 'los activos van primero');
  esperar(await request('GET', '/clientes?estado=raro', null, a.token), 400, 'estado inválido');
  r = await request('GET', '/clientes?estado=activos', null, b.token);
  ok(!incluye(r, id), 'B no ve a los clientes de A');

  console.log('\n--- Citas con casoId ---');
  const tipoCaso = await primero('/tipos-caso', admin);
  const tipoCita = await primero('/tipos-cita', admin);
  const oficina = await primero('/oficinas', admin);
  const cuerpo = { clienteId: id, areaDerechoId: tipoCaso.areaDerechoId, tipoCasoId: tipoCaso.id, tipoCitaId: tipoCita.id, oficinaId: oficina.id, fecha: diaHabil(), hora: '10:00', casoId };
  r = await request('POST', '/citas', cuerpo, a.token);
  ok(r.status === 201 && r.data.casoId === casoId, `cita con casoId (${r.status})`);
  r = await request('POST', '/citas', { ...cuerpo, hora: '11:00', casoId: '00000000-0000-4000-8000-000000000000' }, a.token);
  esperar(r, 404, 'caso inexistente');
  r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK Otro cliente' }, a.token);
  creados.clientes.push(r.data.id);
  r = await request('POST', '/citas', { ...cuerpo, clienteId: r.data.id, hora: '11:30' }, a.token);
  esperar(r, 400, 'caso de otro cliente');
  r = await request('POST', '/citas', { ...cuerpo, hora: '12:00', abogadoId: b.id }, b.token);
  ok(r.status === 404, `B no usa el caso de A (${r.status})`);

  console.log('\n--- La CI del cliente es dato conocido para la anonimización ---');
  const doc = await subirArchivo(`/casos/${casoId}/documentos`, { nombre: 'ci.txt', tipo: 'text/plain', contenido: Buffer.from('El interesado se identifica con el numero 9876543 y vive en la ciudad.\n') }, {}, a.token);
  esperar(doc, 201, 'A sube un documento con la CI sin etiqueta');
  if (doc.data && doc.data.id) {
    const an = await request('POST', `/casos/${casoId}/documentos/${doc.data.id}/anonimizacion`, null, a.token);
    ok(an.status === 200 || an.status === 201, `anonimiza (${an.status})`);
    ok(!JSON.stringify(an.data).includes('9876543'), 'el texto anonimizado no trae la CI del cliente');
  }

  console.log('\n--- CI con complemento: el texto trae solo el número base ---');
  r = await request('PUT', `/clientes/${id}`, { ci: '1234567-1B' }, a.token);
  ok(r.status === 200 && r.data.ci === '1234567-1B', `el cliente guarda la CI con complemento (${r.status})`);
  const doc2 = await subirArchivo(`/casos/${casoId}/documentos`, { nombre: 'ci2.txt', tipo: 'text/plain', contenido: Buffer.from('El interesado se identifica con el numero 1234567 y vive en la ciudad.\n') }, {}, a.token);
  esperar(doc2, 201, 'A sube un documento con solo el número base de la CI');
  if (doc2.data && doc2.data.id) {
    const an2 = await request('POST', `/casos/${casoId}/documentos/${doc2.data.id}/anonimizacion`, null, a.token);
    const bloqueado = an2.status >= 400;
    ok(bloqueado || !JSON.stringify(an2.data).includes('1234567'), `la CI con complemento sale anonimizada o bloqueada (${an2.status})`);
  }
});
