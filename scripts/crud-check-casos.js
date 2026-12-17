/**
 * scripts/crud-check-casos.js
 * Verifica casos y clientes: CRUD, roles y aislamiento entre dos abogados (A no ve ni toca lo de B).
 * Crea registros temporales "ZZ-CHECK ..." y los elimina al terminar.
 * Uso (con el backend corriendo): node scripts/crud-check-casos.js
 */
const { request, ok, esperar, incluye, crearAbogado, crearUsuarioAbogado, ejecutar } = require('./lib/comun');

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);

  console.log('\n--- /clientes: aislamiento ---');
  let r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK cliente A', abogadoId: b.id }, a.token);
  esperar(r, 201, 'A crea un cliente');
  const clienteId = r.data && r.data.id;
  if (!clienteId) return;
  creados.clientes.push(clienteId);
  ok(r.data.abogadoId === a.id, 'el responsable sale del token, no del cuerpo');

  r = await request('GET', '/clientes', null, b.token);
  ok(r.status === 200 && !incluye(r, clienteId), 'B no ve el cliente de A en la lista');
  esperar(await request('GET', `/clientes/${clienteId}`, null, b.token), 404, 'B abre el cliente de A');
  esperar(await request('PUT', `/clientes/${clienteId}`, { nombreCompleto: 'ZZ-CHECK robado' }, b.token), 404, 'B edita el cliente de A');
  esperar(await request('DELETE', `/clientes/${clienteId}`, null, a.token), 403, 'un abogado no borra clientes');
  esperar(await request('PUT', `/clientes/${clienteId}`, { abogadoId: b.id }, a.token), 400, 'A intenta reasignar su cliente');
  esperar(await request('GET', `/clientes/${clienteId}`, null, admin), 200, 'el admin lo ve');
  esperar(await request('GET', `/clientes/${clienteId}`), 401, 'sin token');

  console.log('\n--- /casos: CRUD y aislamiento ---');
  const nuevo = { titulo: 'ZZ-CHECK caso A', clienteId };
  esperar(await request('POST', '/casos', nuevo, b.token), 404, 'B abre un caso con el cliente de A');
  esperar(await request('POST', '/casos', nuevo, admin), 400, 'el admin crea sin indicar abogado');
  r = await request('POST', '/casos', { ...nuevo, abogadoId: b.id }, a.token);
  esperar(r, 201, 'A crea un caso');
  const casoId = r.data && r.data.id;
  if (!casoId) return;
  ok(r.data.abogadoId === a.id, 'el caso queda a nombre de A aunque el cuerpo diga B');

  const base = `/casos/${casoId}`;
  r = await request('GET', '/casos', null, b.token);
  ok(r.status === 200 && !incluye(r, casoId), 'B no ve el caso en la lista');
  r = await request('GET', `/casos?abogadoId=${a.id}`, null, b.token);
  ok(r.status === 200 && !incluye(r, casoId), 'filtrar por el abogado A no le sirve a B');
  r = await request('GET', '/casos', null, admin);
  ok(incluye(r, casoId), 'el admin lo ve en la lista');
  esperar(await request('GET', base, null, b.token), 404, 'B abre el caso de A');
  esperar(await request('PUT', base, { titulo: 'ZZ-CHECK robado' }, b.token), 404, 'B edita el caso de A');
  esperar(await request('PATCH', `${base}/estado`, { estado: 'cerrado' }, b.token), 404, 'B cambia el estado');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ' }, b.token), 404, 'B añade una actuación');

  r = await request('PUT', base, { titulo: 'ZZ-CHECK caso editado' }, a.token);
  ok(r.status === 200 && r.data.titulo === 'ZZ-CHECK caso editado', 'A edita su caso');
  esperar(await request('PUT', base, { abogadoId: b.id }, a.token), 400, 'A intenta pasar el caso a B');
  esperar(await request('PATCH', `${base}/estado`, { estado: 'en_proceso' }, a.token), 200, 'A cambia el estado');
  esperar(await request('POST', `${base}/actuaciones`, { tipo: 'nota', titulo: 'ZZ-CHECK' }, a.token), 201, 'A añade una actuación');
  esperar(await request('DELETE', base, null, a.token), 403, 'un abogado no borra casos');

  esperar(await request('PUT', base, { abogadoId: b.id }, admin), 400, 'el admin pasa el caso a B sin reasignar el cliente');
  esperar(await request('POST', '/casos', { ...nuevo, abogadoId: b.id }, admin), 400, 'el admin abre un caso de B con un cliente de A');
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso cerrado', clienteId }, a.token);
  const cerradoId = r.data && r.data.id;
  ok(!!cerradoId, 'A abre un segundo caso');
  esperar(await request('PATCH', `/casos/${cerradoId}/estado`, { estado: 'cerrado' }, a.token), 200, 'A lo cierra');

  esperar(await request('PUT', `/clientes/${clienteId}`, { abogadoId: b.id }, admin), 200, 'el admin reasigna el cliente a B');
  r = await request('GET', base, null, b.token);
  ok(r.status === 200 && r.data.abogadoId === b.id, 'el caso abierto pasa a B');
  r = await request('GET', `/casos/${cerradoId}`, null, a.token);
  ok(r.status === 200 && r.data.abogadoId === a.id, 'el caso cerrado se queda con A');
  esperar(await request('GET', `/casos/${cerradoId}`, null, b.token), 404, 'B no ve el historial cerrado de A');
  esperar(await request('PATCH', `/casos/${cerradoId}/estado`, { estado: 'en_proceso' }, a.token), 400, 'A intenta reabrir un caso de un cliente que ya no es suyo');
  esperar(await request('PUT', `/casos/${cerradoId}`, { estado: 'en_proceso' }, a.token), 400, 'tampoco puede reabrirlo editándolo');
  esperar(await request('PUT', `/clientes/${clienteId}`, { abogadoId: null }, admin), 400, 'no se puede dejar sin responsable con casos abiertos');
  esperar(await request('GET', base, null, a.token), 404, 'tras reasignar, A ya no lo ve');

  console.log('\n--- cliente sin responsable ---');
  r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK sin responsable' }, admin);
  const libreId = r.data && r.data.id;
  ok(r.status === 201 && r.data.abogadoId === null, 'el admin crea un cliente sin responsable');
  if (libreId) {
    creados.clientes.push(libreId);
    const caso = { titulo: 'ZZ-CHECK caso libre', clienteId: libreId };
    esperar(await request('POST', '/casos', caso, a.token), 404, 'un abogado no puede tomar un cliente sin responsable');
    esperar(await request('POST', '/casos', { ...caso, abogadoId: a.id }, admin), 201, 'el admin abre un caso para A');
    r = await request('GET', `/clientes/${libreId}`, null, a.token);
    ok(r.status === 200 && r.data.abogadoId === a.id, 'el cliente queda a cargo de A');
  }

  console.log('\n--- código de caso tras borrar ---');
  r = await request('GET', `/casos/${cerradoId}`, null, admin);
  const codigoMayor = r.data && r.data.codigoCaso;
  esperar(await request('DELETE', base, null, admin), 200, 'el admin borra el primer caso');
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso tras borrar', clienteId, abogadoId: b.id }, admin);
  esperar(r, 201, 'crear otro caso después de borrar uno no choca con un código existente');
  const numero = (codigo) => Number(String(codigo || '').split('-').pop());
  ok(r.status === 201 && numero(r.data.codigoCaso) > numero(codigoMayor), `el código nuevo (${r.data && r.data.codigoCaso}) sigue al mayor (${codigoMayor})`);
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso seguido', clienteId, abogadoId: b.id }, admin);
  esperar(r, 201, 'y el siguiente también');

  console.log('\n--- usuario abogado sin perfil ---');
  const suelto = await crearUsuarioAbogado(admin, 'suelto');
  creados.usuarios.push(suelto.usuarioId);
  esperar(await request('GET', '/clientes', null, suelto.token), 403, 'sin perfil vinculado no ve clientes');
  esperar(await request('GET', '/casos', null, suelto.token), 403, 'sin perfil vinculado no ve casos');
});
