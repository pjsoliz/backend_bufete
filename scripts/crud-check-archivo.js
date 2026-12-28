/**
 * scripts/crud-check-archivo.js
 * Archivar en vez de borrar, paginación de listados y autorización del cliente para usar IA:
 * - `pagina`/`porPagina` con el total en `X-Total-Count`; sin `pagina`, el listado completo de siempre;
 * - DELETE archiva; solo `?definitivo=true` borra; un cliente con asuntos abiertos no se archiva (409) y uno archivado no
 *   sale en los listados ni admite casos hasta restaurarlo;
 * - consentimiento: se registra, se retira y queda como actuación; aislamiento entre abogados (404).
 * Con IA_EXIGIR_CONSENTIMIENTO=true en el servidor (y aquí) comprueba además que sin él no se envía nada a la IA.
 * Uso: node scripts/crud-check-archivo.js
 */
const { request, subirArchivo, ok, esperar, incluye, crearAbogado, ejecutar } = require('./lib/comun');

const BASE = process.env.API_BASE_URL || 'http://localhost:3000/api';
async function listar(ruta, token) {
  const r = await fetch(BASE + ruta, { headers: { Authorization: `Bearer ${token}` } });
  const expuestas = r.headers.get('access-control-expose-headers') || '';
  return { status: r.status, data: await r.json(), total: Number(r.headers.get('x-total-count')), expuestas };
}

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const clientes = [];
  for (let i = 1; i <= 5; i++) {
    const r = await request('POST', '/clientes', { nombreCompleto: `ZZ-CHECK archivo ${i}`, telefono: `7000000${i}`, forzar: true }, a.token);
    clientes.push(r.data.id);
    creados.clientes.push(r.data.id);
  }
  const casos = [];
  for (let i = 1; i <= 5; i++) {
    const r = await request('POST', '/casos', { titulo: `ZZ-CHECK caso ${i}`, clienteId: clientes[0] }, a.token);
    casos.push(r.data.id);
  }

  console.log('\n--- Paginación ---');
  for (const ruta of ['/clientes', '/casos']) {
    const todo = await listar(ruta, a.token);
    ok(todo.data.length === 5 && todo.total === 5, `${ruta} sin pagina: todo (${todo.data.length}) y total ${todo.total}`);
    ok(todo.expuestas.includes('X-Total-Count'), `${ruta}: la cabecera del total es visible para el navegador`);
    const vistos = [];
    for (const p of [1, 2, 3]) {
      const r = await listar(`${ruta}?pagina=${p}&porPagina=2`, a.token);
      ok(r.data.length === (p === 3 ? 1 : 2) && r.total === 5, `${ruta} página ${p}: ${r.data.length} filas de ${r.total}`);
      vistos.push(...r.data.map((x) => x.id));
    }
    ok(vistos.join() === todo.data.map((x) => x.id).join() && new Set(vistos).size === 5, `${ruta}: las páginas juntas son el listado, en el mismo orden`);
    const busca = await listar(`${ruta}?pagina=1&porPagina=2&busqueda=ZZ-CHECK%20${ruta === '/casos' ? 'caso' : 'archivo'}%203`, a.token);
    ok(busca.data.length === 1 && busca.total === 1, `${ruta}: la búsqueda se combina con la paginación`);
    for (const q of ['pagina=0', 'pagina=x', 'pagina=1&porPagina=0', 'pagina=1&porPagina=101']) {
      esperar(await listar(`${ruta}?${q}`, a.token), 400, `${ruta}?${q}`);
    }
    ok((await listar(`${ruta}?pagina=1`, b.token)).total === 0, `${ruta}: B no cuenta lo de A`);
  }

  console.log('\n--- Autorización del cliente para IA ---');
  const ruta = `/casos/${casos[0]}/consentimiento-ia`;
  esperar(await request('PUT', ruta, { otorgado: true }, null), 401, 'sin token');
  esperar(await request('PUT', ruta, { otorgado: true }, b.token), 404, 'B no registra en un caso de A');
  esperar(await request('PUT', ruta, {}, a.token), 400, 'falta otorgado');
  const conv = (await request('POST', '/agente/conversaciones', { casoId: casos[0] }, a.token)).data.id;
  const preguntar = () => request('POST', `/agente/conversaciones/${conv}/mensajes`, { texto: '¿Qué es la asistencia familiar?' }, a.token);
  let r;
  if (process.env.IA_EXIGIR_CONSENTIMIENTO === 'true') {
    r = await preguntar();
    ok(r.status === 422 && r.data.codigo === 'sin_consentimiento' && r.data.casoId === casos[0], `chat del caso sin autorización: 422 (${r.status} ${r.data && r.data.codigo})`);
    const doc = await subirArchivo(`/casos/${casos[0]}/documentos`, { nombre: 'zz.txt', tipo: 'text/plain', contenido: Buffer.from('Texto ficticio de prueba para el documento.') }, { tipoDocumento: 'otro' }, a.token);
    const cuerpo = { agente: 'resumen', documentoIds: [doc.data && doc.data.id] };
    r = await request('POST', `/casos/${casos[0]}/ia/tareas`, cuerpo, a.token);
    ok(r.status === 422 && r.data.codigo === 'sin_consentimiento', `documento sin autorización: 422 (${r.status} ${r.data && (r.data.codigo || r.data.message)})`);
  }
  r = await request('PUT', ruta, { otorgado: true }, a.token);
  ok(r.status === 200 && r.data.otorgado === true && !!r.data.fecha, 'A registra la autorización');
  const fecha = r.data.fecha;
  r = await request('PUT', ruta, { otorgado: true }, a.token);
  ok(r.data.fecha === fecha, 'repetirla no cambia la fecha');
  r = await request('GET', `/casos/${casos[0]}`, null, a.token);
  ok(!!r.data.iaConsentimientoEn, 'el caso muestra la fecha');
  ok(r.data.actuaciones.filter((x) => x.tipo === 'consentimiento_ia').length === 1, 'queda una sola actuación');
  if (process.env.IA_EXIGIR_CONSENTIMIENTO === 'true') {
    r = await preguntar();
    ok(r.status !== 422, `con autorización el chat del caso sigue (${r.status})`);
  }
  r = await request('PUT', ruta, { otorgado: false }, a.token);
  ok(r.status === 200 && r.data.otorgado === false && r.data.fecha === null, 'A la retira');

  console.log('\n--- Archivar ---');
  esperar(await request('DELETE', `/casos/${casos[1]}`, null, admin), 403, 'el admin no toca casos');
  esperar(await request('DELETE', `/casos/${casos[1]}`, null, b.token), 404, 'B no archiva el de A');
  esperar(await request('DELETE', `/casos/${casos[1]}`, null, a.token), 200, 'DELETE del dueño: archiva');
  r = await request('GET', `/casos/${casos[1]}`, null, a.token);
  ok(r.status === 200 && r.data.estado === 'archivado' && !!r.data.fechaCierre, 'el caso sigue existiendo, archivado');
  ok(!incluye(await request('GET', '/casos?sinArchivados=true', null, a.token), casos[1]), 'sinArchivados lo oculta');
  ok(incluye(await request('GET', '/casos', null, a.token), casos[1]), 'el listado completo lo incluye');
  r = await request('POST', `/clientes/${clientes[0]}/archivar`, null, a.token);
  ok(r.status === 409 && r.data.codigo === 'cliente_con_pendientes', `cliente con casos abiertos: 409 (${r.status})`);
  esperar(await request('POST', `/clientes/${clientes[1]}/archivar`, null, b.token), 404, 'B no archiva clientes de A');
  esperar(await request('POST', `/clientes/${clientes[1]}/archivar`, null, a.token), 200, 'A archiva un cliente sin asuntos');
  ok(!incluye(await request('GET', '/clientes', null, a.token), clientes[1]), 'ya no sale en el listado');
  ok(incluye(await request('GET', '/clientes?estado=archivados', null, a.token), clientes[1]), 'sale en archivados');
  esperar(await request('POST', '/casos', { titulo: 'ZZ-CHECK x', clienteId: clientes[1] }, a.token), 400, 'no admite casos nuevos');
  esperar(await request('POST', `/clientes/${clientes[1]}/restaurar`, null, b.token), 404, 'B no restaura clientes de A');
  esperar(await request('POST', `/clientes/${clientes[1]}/restaurar`, null, a.token), 200, 'A lo restaura');
  ok(incluye(await request('GET', '/clientes', null, a.token), clientes[1]), 'vuelve al listado');
  esperar(await request('DELETE', `/casos/${casos[1]}?definitivo=true`, null, b.token), 404, 'B no borra el de A');
  esperar(await request('DELETE', `/casos/${casos[1]}?definitivo=true`, null, a.token), 200, 'borrado definitivo del dueño');
  esperar(await request('GET', `/casos/${casos[1]}`, null, a.token), 404, 'ahora sí, ya no existe');
});
