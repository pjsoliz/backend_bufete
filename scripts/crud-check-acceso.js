/**
 * scripts/crud-check-acceso.js
 * Recuperar la contraseña por correo y verificación en dos pasos (Fase 12, paso 4). Abre un buzón falso en el puerto de
 * BREVO_URL: no sale ningún correo de verdad.
 * Uso: npm run build && CORREO=1 bash scripts/pruebas-aisladas.sh 8 acceso
 */
const http = require('http');
const { execFileSync, spawnSync } = require('child_process');
const { request, ok, esperar, ejecutar } = require('./lib/comun');
const { codigoDe, verificarTotp, pasoActual, aBase32 } = require('../dist/auth/totp');

const ADMIN = { email: process.env.SMOKE_EMAIL || 'admin@bufete.com', password: process.env.SMOKE_PASSWORD || 'admin123' };
const CLAVE = 'Check12345';
const sql = (q) => execFileSync('docker', ['exec', 'bufete-postgres', 'psql', '-U', 'postgres', '-d', process.env.DB_DATABASE, '-Atqc', q], { encoding: 'utf8' }).trim();
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const buzon = [];
let rechazar = false;
const servidor = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (!rechazar) buzon.push({ clave: req.headers['api-key'], ...JSON.parse(raw) });
    res.writeHead(rechazar ? 500 : 201, { 'Content-Type': 'application/json' }).end('{}');
  });
});
const para = (email) => buzon.filter((m) => m.to[0].email === email);
const tokenDe = (m) => (m.textContent.match(/\/auth\/acceso#(\S+)/) || [])[1];

ejecutar(async (admin, creados) => {
  if (!process.env.BREVO_URL || !/prueba/.test(process.env.DB_DATABASE || '')) throw new Error('Solo con CORREO=1 bash scripts/pruebas-aisladas.sh');
  await new Promise((r) => servidor.listen(Number(new URL(process.env.BREVO_URL).port), r));
  const idAdmin = sql(`SELECT id FROM usuarios WHERE email = '${ADMIN.email}'`);

  console.log('--- cuenta nueva por correo ---');
  const email = `zz.acceso.${Date.now()}@example.com`;
  let r = await request('POST', '/usuarios', { nombreCompleto: 'ZZ-CHECK acceso', email }, admin);
  const id = r.data.id;
  creados.usuarios.push(id);
  r = await request('POST', `/usuarios/${id}/enlace-acceso`, null, admin);
  ok(r.status === 201 && r.data.enviadoA === email && !('token' in r.data), 'el enlace va a su dueño y el administrador no lo recibe');
  const [alta] = para(email);
  ok(alta && alta.clave === 'clave-de-prueba' && alta.sender.email === 'pruebas@example.com' && !alta.htmlContent && alta.textContent.includes('http://localhost:4200/auth/acceso#'), 'correo en texto simple con el enlace a la web');
  esperar(await request('POST', '/auth/definir-contrasena', { token: tokenDe(alta), nueva: CLAVE }), 204, 'con ese enlace crea su contraseña');
  await dormir(300);
  ok(para(email).length === 2 && !tokenDe(para(email)[1]), 'y recibe un aviso de que quedó lista');
  rechazar = true;
  esperar(await request('POST', `/usuarios/${id}/enlace-acceso`, null, admin), 502, 'si el correo falla, el administrador lo sabe');
  rechazar = false;
  sql(`UPDATE usuarios SET reset_password_token = NULL, reset_password_expires = NULL WHERE id = '${id}'`);

  console.log('\n--- recuperar ---');
  ok((await request('GET', '/auth/opciones')).data.recuperarPorCorreo === true, 'la pantalla sabe que puede ofrecerlo');
  buzon.length = 0;
  esperar(await request('POST', '/auth/recuperar', { email: 'no.existe@example.com' }), 204, 'correo sin cuenta: misma respuesta');
  esperar(await request('POST', '/auth/recuperar', { email: 'no-es-correo' }), 400, 'correo mal escrito');
  const varias = await Promise.all([1, 2, 3].map(() => request('POST', '/auth/recuperar', { email: email.toUpperCase() })));
  ok(varias.every((x) => x.status === 204), 'tres peticiones a la vez');
  await dormir(700);
  ok(buzon.length === 1 && para(email).length === 1, `llega un solo correo, y solo a quien tiene cuenta (${buzon.length})`);
  const token = tokenDe(buzon[0]);
  ok(!sql(`SELECT reset_password_token FROM usuarios WHERE id = '${id}'`).includes(token), 'en la base solo queda la huella');
  const caduca = Number(sql(`SELECT round(extract(epoch FROM reset_password_expires - now()::timestamp) / 60) FROM usuarios WHERE id = '${id}'`));
  ok(Math.abs(((caduca % 60) + 60) % 60) <= 1 || Math.abs(((caduca % 60) + 60) % 60) >= 59, `caduca en una hora (${caduca})`);
  esperar(await request('POST', '/auth/login', { email, password: CLAVE }), 200, 'la contraseña anterior sigue valiendo hasta usar el enlace');
  esperar(await request('POST', '/auth/definir-contrasena', { token, nueva: 'OtraClave123' }), 204, 'cambia la contraseña');
  esperar(await request('POST', '/auth/definir-contrasena', { token, nueva: 'OtraClave456' }), 400, 'el enlace no vale dos veces');
  esperar(await request('POST', '/auth/login', { email, password: CLAVE }), 401, 'la anterior ya no entra');
  await dormir(300);
  buzon.length = 0;
  await request('POST', '/auth/recuperar', { email });
  await dormir(500);
  const vencido = tokenDe(buzon[0]);
  sql(`UPDATE usuarios SET reset_password_expires = reset_password_expires - interval '61 minutes' WHERE id = '${id}'`);
  esperar(await request('POST', '/auth/definir-contrasena', { token: vencido, nueva: 'OtraClave789' }), 400, 'pasada la hora no vale');
  await request('PUT', `/usuarios/${id}`, { activo: false }, admin);
  buzon.length = 0;
  esperar(await request('POST', '/auth/recuperar', { email }), 204, 'cuenta suspendida: misma respuesta');
  await dormir(500);
  ok(buzon.length === 0, 'pero no se le envía nada');
  await request('PUT', `/usuarios/${id}`, { activo: true, email: `nuevo.${email}` }, admin);
  await dormir(300);
  ok(para(email).length === 1 && /cambió/i.test(para(email)[0].textContent), 'si el administrador cambia el correo, avisa al anterior');

  console.log('\n--- código de la app (vectores del RFC 6238) ---');
  const semilla = aBase32(Buffer.from('12345678901234567890'));
  for (const [t, c] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']]) ok(codigoDe(semilla, pasoActual(t * 1000)) === c, `segundo ${t}`);
  ok(verificarTotp(semilla, '287082', 0, 59000) === 1 && verificarTotp(semilla, '287082', 1, 59000) === null && verificarTotp(semilla, '287082', 0, 159000) === null, 'ni repetido ni viejo');

  console.log('\n--- activar los dos pasos ---');
  const token2 = (await request('POST', '/auth/login', { email: `nuevo.${email}`, password: 'OtraClave123' })).data.access_token;
  esperar(await request('GET', '/auth/dos-pasos', null, token2), 403, 'es solo para el administrador');
  esperar(await request('GET', '/auth/dos-pasos'), 401, 'sin sesión');
  esperar(await request('POST', '/auth/dos-pasos/iniciar', { contrasena: 'mala' }, admin), 400, 'contraseña equivocada');
  r = await request('POST', '/auth/dos-pasos/iniciar', { contrasena: ADMIN.password }, admin);
  ok(r.status === 200 && /^[A-Z2-7]{32}$/.test(r.data.secreto) && r.data.qr.startsWith('data:image/png;base64,'), 'secreto y QR');
  const secreto = r.data.secreto;
  ok(!sql('SELECT secreto_cifrado FROM dos_pasos').includes(secreto), 'el secreto se guarda cifrado');
  ok(!!(await request('POST', '/auth/login', ADMIN)).data.access_token, 'a medio configurar no pide código: nadie se queda fuera');
  const libre = () => sql('UPDATE dos_pasos SET ultimo_paso = 0, fallos = 0, bloqueado_hasta = NULL');
  const ahora = () => codigoDe(secreto, pasoActual());
  esperar(await request('POST', '/auth/dos-pasos/activar', { codigo: '000000' }, admin), 400, 'código equivocado');
  r = await request('POST', '/auth/dos-pasos/activar', { codigo: ahora() }, admin);
  const { codigosRespaldo, access_token: nueva } = r.data;
  ok(r.status === 200 && codigosRespaldo.length === 10 && new Set(codigosRespaldo).size === 10 && /^[A-Z2-7]{5}-[A-Z2-7]{5}$/.test(codigosRespaldo[0]), 'activado, con diez códigos de respaldo');
  esperar(await request('GET', '/usuarios', null, admin), 401, 'las sesiones anteriores se cierran');
  r = await request('GET', '/auth/dos-pasos', null, nueva);
  ok(r.data.activo && r.data.codigosRestantes === 10, 'la sesión actual sigue');
  esperar(await request('POST', '/auth/dos-pasos/iniciar', { contrasena: ADMIN.password }, nueva), 409, 'no se puede sustituir el secreto estando activo');

  console.log('\n--- entrar con dos pasos ---');
  const paso1 = async () => (await request('POST', '/auth/login', ADMIN)).data;
  const paso2 = async (codigo, d) => request('POST', '/auth/login/codigo', { desafio: d || (await paso1()).desafio, codigo });
  const p = await paso1();
  ok(p.requiereCodigo === true && !p.access_token && !p.user, 'la contraseña sola no abre la sesión');
  esperar(await request('GET', '/usuarios', null, p.desafio), 401, 'el desafío no sirve como sesión');
  esperar(await request('POST', '/auth/login', { ...ADMIN, password: 'clave-mala' }), 401, 'con la contraseña mal no se llega al código');
  esperar(await paso2(ahora(), nueva), 401, 'una sesión no sirve como desafío');
  esperar(await paso2(ahora()), 400, 'el código usado al activar no vale otra vez');
  libre();
  const c = ahora();
  const dos = await Promise.all([paso2(c), paso2(c)]);
  ok(dos.map((x) => x.status).sort().join() === '200,400', `el mismo código a la vez entra una sola vez (${dos.map((x) => x.status)})`);
  const sesion = dos.find((x) => x.status === 200).data;
  esperar(await request('GET', '/usuarios', null, sesion.access_token), 200, 'con el código entra');
  esperar(await paso2(codigosRespaldo[0].toLowerCase()), 200, 'un código de respaldo también entra');
  esperar(await paso2(codigosRespaldo[0]), 400, 'pero solo una vez');
  ok((await request('GET', '/auth/dos-pasos', null, sesion.access_token)).data.codigosRestantes === 9, 'quedan nueve');
  libre();
  for (let i = 0; i < 4; i++) await paso2('111111');
  r = await paso2('111111');
  ok(r.status === 429 && r.data.codigo === 'dos_pasos_bloqueado', `al quinto fallo se bloquea (${r.status})`);
  esperar(await paso2(ahora()), 429, 'bloqueado, ni el código bueno entra');
  sql("UPDATE dos_pasos SET bloqueado_hasta = now() - interval '1 second'");
  libre();
  esperar(await paso2(ahora()), 200, 'pasado el bloqueo vuelve a entrar');

  console.log('\n--- recuperar la contraseña no quita el segundo paso ---');
  buzon.length = 0;
  sql(`UPDATE usuarios SET reset_password_token = NULL, reset_password_expires = NULL WHERE id = '${idAdmin}'`);
  await request('POST', '/auth/recuperar', { email: ADMIN.email });
  await dormir(500);
  const viejo = (await paso1()).desafio;
  await request('POST', '/auth/definir-contrasena', { token: tokenDe(buzon[0]), nueva: 'AdminNueva123' });
  esperar(await paso2(ahora(), viejo), 401, 'cambiar la contraseña anula los accesos a medias');
  r = await request('POST', '/auth/login', { email: ADMIN.email, password: 'AdminNueva123' });
  ok(r.data.requiereCodigo === true, 'sigue pidiendo el código');
  libre();
  const final = (await paso2(ahora(), r.data.desafio)).data.access_token;

  console.log('\n--- desactivar ---');
  libre();
  esperar(await request('POST', '/auth/dos-pasos/desactivar', { contrasena: 'mala', codigo: ahora() }, final), 400, 'sin la contraseña');
  esperar(await request('POST', '/auth/dos-pasos/desactivar', { contrasena: 'AdminNueva123', codigo: '000000' }, final), 400, 'sin el código');
  buzon.length = 0;
  esperar(await request('POST', '/auth/dos-pasos/desactivar', { contrasena: 'AdminNueva123', codigo: codigosRespaldo[1] }, final), 204, 'con los dos, sí');
  await dormir(300);
  ok(para(ADMIN.email).length === 1, 'y avisa por correo');
  sql(`INSERT INTO dos_pasos (usuario_id, secreto_cifrado, activado_en) VALUES ('${idAdmin}', 'x', now())`);
  const q = spawnSync('node', ['scripts/quitar-dos-pasos.js', ADMIN.email.toUpperCase()], { encoding: 'utf8' });
  ok(q.status === 0 && sql('SELECT count(*) FROM dos_pasos') === '0', 'el script de emergencia la quita');
  r = await request('POST', '/auth/login', { email: ADMIN.email, password: 'AdminNueva123' });
  const limpia = await request('DELETE', `/usuarios/${id}`, null, r.data.access_token);
  ok(!!r.data.access_token && limpia.status === 200, 'y se entra solo con la contraseña');
});
