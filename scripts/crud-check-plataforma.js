/**
 * scripts/crud-check-plataforma.js
 * El administrador gestiona cuentas, no expedientes:
 * - recibe 403 en TODAS las rutas de expedientes. La lista se saca del OpenAPI (/api/docs-json), así que una ruta nueva
 *   que se olvide de cerrar hace fallar esta prueba;
 * - GET /reportes/plataforma solo trae cifras de cuentas y consumo, sin nada de clientes ni casos;
 * - no puede llegar a los expedientes moviendo fichas ni borrando cuentas.
 * Uso (con el backend corriendo): node scripts/crud-check-plataforma.js
 */
const { request, ok, esperar, crearAbogado, crearUsuarioAbogado, ejecutar } = require('./lib/comun');

const ID = '00000000-0000-4000-8000-000000000000';
/** Lo único que un administrador puede pedir. Cualquier otra ruta debe responderle 403. */
const PERMITIDAS = [/^\/auth\//, /^\/salud/, /^\/usuarios/, /^\/abogados/, /^\/(areas-derecho|tipos-caso|tipos-cita|oficinas)/, /^\/reportes\/plataforma$/, /^\/(planes|suscripciones)/, /^\/legal\/0{8}-/];
const claves = (o) => Object.keys(o || {}).sort().join();

ejecutar(async (admin, creados) => {
  console.log('--- el admin no entra en ninguna ruta de expedientes ---');
  const base = (process.env.API_BASE_URL || 'http://localhost:3000/api').replace(/\/$/, '');
  const doc = await (await fetch(`${base}/docs-json`)).json();
  const rutas = Object.entries(doc.paths).flatMap(([ruta, metodos]) =>
    Object.keys(metodos).map((m) => [m.toUpperCase(), ruta.replace(/^\/api/, '').replace(/\{[^}]+\}/g, ID)]),
  );
  const cerradas = rutas.filter(([, r]) => !PERMITIDAS.some((p) => p.test(r)));
  ok(cerradas.length >= 60, `rutas de expedientes encontradas: ${cerradas.length} de ${rutas.length}`);
  const abiertas = [];
  for (const [metodo, ruta] of cerradas) {
    const r = await request(metodo, ruta, null, admin);
    if (r.status !== 403) abiertas.push(`${metodo} ${ruta} -> ${r.status}`);
  }
  ok(abiertas.length === 0, `todas responden 403 al admin ${abiertas.join(' | ')}`);

  console.log('\n--- informe de plataforma ---');
  const antes = (await request('GET', '/reportes/plataforma', null, admin)).data;
  const a = await crearAbogado(admin, 'a', creados);
  const suelto = await crearUsuarioAbogado(admin, 'suelto');
  creados.usuarios.push(suelto.usuarioId);
  let r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK Clienta Reservada', telefono: '70000099' }, a.token);
  const clienteId = r.data && r.data.id;
  creados.clientes.push(clienteId);
  r = await request('POST', '/usuarios', { nombreCompleto: 'ZZ-CHECK sin estrenar', email: `zz.check.nuevo.${Date.now()}@example.com` }, admin);
  creados.usuarios.push(r.data.id);

  esperar(await request('GET', '/reportes/plataforma', null, a.token), 403, 'un abogado no lo ve');
  esperar(await request('GET', '/reportes/plataforma'), 401, 'sin token');
  for (const m of ['2', '13', 'abc']) esperar(await request('GET', `/reportes/plataforma?meses=${m}`, null, admin), 400, `meses=${m}`);
  r = await request('GET', '/reportes/plataforma?meses=4', null, admin);
  esperar(r, 200, 'el admin lo ve');
  const d = r.data;
  ok(claves(d) === 'cuentas,ia,porCuenta,porMes', `forma del informe (${claves(d)})`);
  ok(d.cuentas.total === antes.cuentas.total + 3 && d.cuentas.enUso === antes.cuentas.enUso + 2 && d.cuentas.sinEstrenar === antes.cuentas.sinEstrenar + 1, `cuenta las tres altas, dos en uso y una sin estrenar (${JSON.stringify(d.cuentas)})`);
  ok(d.cuentas.activas + d.cuentas.suspendidas === d.cuentas.total && d.porCuenta.length === d.cuentas.total, 'los totales cuadran con la tabla');
  ok(d.porMes.length === 4 && d.porMes[3].altas >= 3, `cuatro meses, el último con las altas de hoy (${JSON.stringify(d.porMes[3])})`);
  ok(d.porCuenta.every((c) => claves(c) === 'activo,altaEn,email,nombre,tareasMes,tokensMes,ultimoAcceso,usuarioId'), 'cada cuenta solo lleva datos de la cuenta y su consumo');
  ok(d.porCuenta.reduce((s, c) => s + c.tokensMes, 0) <= d.ia.tokensMes, 'el consumo por cuenta no supera el total del mes');
  ok(!/Reservada|70000099/.test(JSON.stringify(d)) && !JSON.stringify(d).includes(clienteId), 'ni rastro de los clientes');
  const mia = d.porCuenta.find((c) => c.usuarioId === a.usuarioId);
  ok(!!mia && Math.abs(Date.parse(mia.ultimoAcceso) - Date.now()) < 120000, `último acceso en hora correcta (${mia && mia.ultimoAcceso})`);

  console.log('\n--- no puede llegar a los expedientes por otro camino ---');
  r = await request('PUT', `/abogados/${a.id}`, { usuarioId: suelto.usuarioId }, admin);
  ok(r.status === 409 && r.data.codigo === 'ficha_vinculada', `pasar la ficha a otra cuenta -> 409 (${r.status})`);
  r = await request('PUT', `/abogados/${a.id}`, { usuarioId: null }, admin);
  ok(r.status === 409, `soltar la ficha -> 409 (${r.status})`);
  esperar(await request('PUT', `/abogados/${a.id}`, { nombre: 'ZZ-CHECK editado', usuarioId: a.usuarioId }, admin), 200, 'editar la ficha sin moverla');
  r = await request('DELETE', `/usuarios/${a.usuarioId}`, null, admin);
  ok(r.status === 409 && r.data.codigo === 'cuenta_con_expedientes', `borrar la cuenta con expedientes -> 409 (${r.status})`);
  r = await request('DELETE', `/abogados/${a.id}`, null, admin);
  ok(r.status === 409, `borrar la ficha con expedientes -> 409 (${r.status})`);
  r = await request('GET', `/abogados/${a.id}`, null, admin);
  ok(r.status === 200 && r.data.citas.length === 0, 'la ficha no trae citas para el admin');

  console.log('\n--- suspender corta el acceso y no borra nada ---');
  esperar(await request('PUT', `/usuarios/${a.usuarioId}`, { activo: false }, admin), 200, 'suspender la cuenta');
  esperar(await request('GET', '/clientes', null, a.token), 401, 'su sesión deja de valer al momento');
  esperar(await request('PUT', `/usuarios/${a.usuarioId}`, { activo: true }, admin), 200, 'reactivarla');
  esperar(await request('GET', `/clientes/${clienteId}`, null, a.token), 200, 'su cliente sigue ahí');
});
