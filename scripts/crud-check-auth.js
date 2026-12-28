/**
 * scripts/crud-check-auth.js
 * Verifica login, perfil propio, cambio de contraseña, sesión (token viejo), límite de intentos (429) y logout.
 * El 429 solo se puede probar si la API NO exime a las conexiones locales (THROTTLE_EXCLUIR_LOCAL=false en el .env de la
 * API, con NODE_ENV=development); si la exención está activa, esa prueba se omite con un aviso. REQUIERE_429=1 la exige.
 * Crea usuarios temporales "ZZ Auth ..." y los elimina al terminar.
 * Uso (con el backend corriendo):
 *   node scripts/crud-check-auth.js            -> comprobaciones automáticas
 *   node scripts/crud-check-auth.js --despues  -> exige que las respuestas ya NO incluyan el campo password
 */
const http = require('http');

const BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000/api';
const ADMIN = {
  email: process.env.SMOKE_EMAIL || 'admin@bufete.com',
  password: process.env.SMOKE_PASSWORD || 'admin123',
};
const DESPUES = process.argv.includes('--despues');

function request(method, endpoint, body, token, extraHeaders) {
  return new Promise((resolve, reject) => {
    const url = new URL(BASE_URL + endpoint);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json', ...(extraHeaders || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
    const req = http.request(
      { hostname: url.hostname, port: url.port, path: url.pathname + url.search, method, headers },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let data = null;
          try {
            data = raw ? JSON.parse(raw) : null;
          } catch {
            data = raw;
          }
          resolve({ status: res.statusCode, data });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

let fallos = 0;
function ok(condicion, mensaje) {
  console.log(`${condicion ? '\u2705' : '\u274c'} ${mensaje}`);
  if (!condicion) fallos++;
}

const mensajeDe = (r) => {
  const m = r.data && r.data.message;
  return Array.isArray(m) ? m.join(' | ') : m || '';
};

async function login(credenciales) {
  const r = await request('POST', '/auth/login', credenciales);
  return r.data && r.data.access_token;
}

function revisarPassword(data, contexto) {
  const hay = !!(data && 'password' in data);
  if (!hay) return ok(true, `${contexto} no devuelve el campo password`);
  if (DESPUES) return ok(false, `${contexto} NO debe devolver el campo password`);
  console.log(`\u26a0\ufe0f  AVISO (ya existía antes): ${contexto} devuelve el campo password (hash).`);
}

const { abrirCuenta } = require('./lib/comun');
const { execFileSync } = require('child_process');
const sql = (q) =>
  execFileSync('docker', ['exec', 'bufete-postgres', 'psql', '-U', 'postgres', '-d', process.env.DB_DATABASE || 'bufete_genesis', '-c', q], { stdio: 'ignore' });

async function crearUsuario(adminToken, extra = {}) {
  const sufijo = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `zz.auth.${sufijo}@example.com`;
  const password = 'Check12345';
  const r = await request('POST', '/usuarios', { nombreCompleto: 'ZZ Auth Check', email, ...extra }, adminToken);
  // Una cuenta suspendida no puede usar el enlace: se abre activa y se suspende después.
  if (r.status === 201 && extra.activo !== false) await abrirCuenta(adminToken, r.data.id, password);
  return { id: r.data && r.data.id, email, password, status: r.status, data: r.data };
}

async function main() {
  const creados = [];
  let adminToken = null;
  try {
    console.log('--- login ---');
    let r = await request('POST', '/auth/login', ADMIN);
    adminToken = r.data && r.data.access_token;
    ok(r.status === 200 && !!adminToken, `login admin -> 200 con token (obtenido ${r.status})`);
    if (!adminToken) throw new Error('no se pudo iniciar sesión como admin');
    const claves = r.data.user ? Object.keys(r.data.user).sort().join(',') : '';
    ok(claves === 'email,id,nombreCompleto,rol', `el login devuelve usuario con id, nombreCompleto, email y rol (${claves})`);

    r = await request('POST', '/auth/login', { email: ADMIN.email, password: 'clave_incorrecta_123' });
    ok(r.status === 401 && mensajeDe(r) === 'Credenciales inválidas', `clave incorrecta -> 401 con su mensaje (obtenido ${r.status})`);
    r = await request('POST', '/auth/login', { email: 'no.existe@example.com', password: 'Check12345' });
    ok(r.status === 401 && mensajeDe(r) === 'Credenciales inválidas', `email desconocido -> 401 con su mensaje (obtenido ${r.status})`);
    r = await request('POST', '/auth/login', { email: 'no-es-email', password: '1' });
    ok(r.status === 400, `cuerpo inválido -> 400 (obtenido ${r.status})`);

    const inactivo = await crearUsuario(adminToken);
    if (inactivo.id) creados.push(inactivo.id);
    ok(inactivo.status === 201, `crear usuario inactivo temporal -> 201 (obtenido ${inactivo.status})`);
    await request('PUT', `/usuarios/${inactivo.id}`, { activo: false }, adminToken);
    r = await request('POST', '/auth/login', { email: inactivo.email, password: inactivo.password });
    ok(r.status === 401 && mensajeDe(r) === 'Usuario inactivo', `usuario inactivo con su contraseña -> 401 con su mensaje (obtenido ${r.status})`);
    r = await request('POST', '/auth/login', { email: inactivo.email, password: 'clave_incorrecta_123' });
    ok(r.status === 401 && mensajeDe(r) === 'Credenciales inválidas', `usuario inactivo con contraseña errónea -> mensaje genérico, no revela la cuenta (obtenido ${r.status}: ${mensajeDe(r)})`);
    r = await request('POST', '/usuarios', { nombreCompleto: 'ZZ Auth Corta', email: `zz.auth.corta.${Date.now()}@example.com`, password: 'Suficiente123' }, adminToken);
    ok(r.status === 400, `el admin no puede fijar la contraseña al crear -> 400 (obtenido ${r.status})`);

    const abogado = await crearUsuario(adminToken);
    if (abogado.id) creados.push(abogado.id);
    ok(abogado.status === 201, `crear abogado temporal -> 201 (obtenido ${abogado.status})`);
    revisarPassword(abogado.data, 'POST /usuarios');
    let abogadoToken = await login({ email: abogado.email, password: abogado.password });
    ok(!!abogadoToken, 'login del abogado temporal');
    r = await request('GET', `/usuarios/${abogado.id}`, null, adminToken);
    ok(r.status === 200 && !!(r.data && r.data.ultimoAcceso), 'el login actualiza ultimoAcceso');

    console.log('\n--- perfil y logout ---');
    r = await request('GET', '/auth/profile', null, abogadoToken);
    const clavesPerfil = r.data ? Object.keys(r.data).sort().join(',') : '';
    ok(
      r.status === 200 && r.data.email === abogado.email && !('password' in r.data),
      `perfil con token -> 200, su propio email y sin password (${clavesPerfil})`,
    );
    r = await request('GET', '/auth/profile');
    ok(r.status === 401, `perfil sin token -> 401 (obtenido ${r.status})`);
    r = await request('POST', '/auth/logout', null, abogadoToken);
    ok(r.status === 200 && mensajeDe(r) === 'Logout exitoso', `logout con token -> 200 con su mensaje (obtenido ${r.status})`);
    r = await request('POST', '/auth/logout');
    ok(r.status === 401, `logout sin token -> 401 (obtenido ${r.status})`);

    console.log('\n--- /auth/register eliminado ---');
    r = await request('POST', '/auth/register', { nombreCompleto: 'ZZ', email: 'zz.reg@example.com', password: 'Check12345' }, adminToken);
    ok(r.status === 404, `POST /auth/register ya no existe -> 404 (obtenido ${r.status})`);

    console.log('\n--- perfil propio ---');
    const otro = await crearUsuario(adminToken);
    if (otro.id) creados.push(otro.id);
    r = await request('PUT', '/auth/perfil', { nombreCompleto: 'ZZ Auth Renombrado' }, abogadoToken);
    ok(r.status === 200 && r.data.nombreCompleto === 'ZZ Auth Renombrado' && !('password' in r.data), `PUT /auth/perfil cambia el nombre -> 200 sin password (obtenido ${r.status})`);
    const emailNuevo = `ZZ.Auth.Nuevo.${Date.now()}@example.com`;
    r = await request('PUT', '/auth/perfil', { email: emailNuevo }, abogadoToken);
    ok(r.status === 400 && r.data.codigo === 'contrasena_requerida', `cambiar el email sin contraseña -> 400 contrasena_requerida (obtenido ${r.status})`);
    r = await request('PUT', '/auth/perfil', { email: emailNuevo, actual: 'incorrecta-123' }, abogadoToken);
    ok(r.status === 400 && r.data.codigo === 'contrasena_actual_incorrecta', `cambiar el email con contraseña errónea -> 400 contrasena_actual_incorrecta (obtenido ${r.status})`);
    r = await request('PUT', '/auth/perfil', { email: otro.email, actual: abogado.password }, abogadoToken);
    ok(r.status === 409 && r.data && r.data.codigo === 'email_en_uso', `email ajeno -> 409 email_en_uso (obtenido ${r.status})`);
    r = await request('PUT', '/auth/perfil', { email: otro.email.toUpperCase(), actual: abogado.password }, abogadoToken);
    ok(r.status === 409, `el correo ajeno en mayúsculas también está en uso -> 409 (obtenido ${r.status})`);
    r = await request('PUT', '/auth/perfil', { nombreCompleto: '   ' }, abogadoToken);
    ok(r.status === 400, `nombre vacío -> 400 (obtenido ${r.status})`);
    r = await request('PUT', '/auth/perfil', { nombreCompleto: '  ZZ Auth Con Espacios  ' }, abogadoToken);
    ok(r.status === 200 && r.data.nombreCompleto === 'ZZ Auth Con Espacios', `el nombre se guarda sin espacios sobrantes (obtenido ${r.status})`);
    r = await request('PUT', '/auth/perfil', { email: emailNuevo, actual: abogado.password }, abogadoToken);
    ok(r.status === 200 && r.data.email === emailNuevo.toLowerCase() && !('password' in r.data), `cambiar el email con la contraseña -> 200, guardado en minúsculas (obtenido ${r.status})`);
    abogado.email = emailNuevo.toLowerCase();
    r = await request('GET', '/auth/profile', null, abogadoToken);
    ok(r.status === 401, `al cambiar el email, el token anterior queda invalidado -> 401 (obtenido ${r.status})`);
    abogadoToken = await login({ email: emailNuevo.toUpperCase(), password: abogado.password });
    ok(!!abogadoToken, 'login con el email nuevo (sin distinguir mayúsculas)');
    r = await request('PUT', '/auth/perfil', { email: 'no-es-email' }, abogadoToken);
    ok(r.status === 400, `email inválido -> 400 (obtenido ${r.status})`);
    r = await request('PUT', '/auth/perfil', { rol: 'admin' }, abogadoToken);
    ok(r.status === 400, `no se puede enviar el rol por el perfil -> 400 (obtenido ${r.status})`);
    r = await request('PUT', '/auth/perfil', { nombreCompleto: 'X' });
    ok(r.status === 401, `perfil sin token -> 401 (obtenido ${r.status})`);

    console.log('\n--- contraseña propia y sesión ---');
    r = await request('PUT', '/auth/contrasena', { actual: 'incorrecta-123', nueva: 'Nueva1234567' }, abogadoToken);
    ok(r.status === 400 && r.data.codigo === 'contrasena_actual_incorrecta', `contraseña actual errónea -> 400 contrasena_actual_incorrecta (obtenido ${r.status})`);
    r = await request('PUT', '/auth/contrasena', { actual: abogado.password, nueva: 'Corta123' }, abogadoToken);
    ok(r.status === 400, `contraseña nueva de 8 caracteres -> 400 (obtenido ${r.status})`);
    r = await request('PUT', '/auth/contrasena', { actual: abogado.password, nueva: abogado.password }, abogadoToken);
    ok(r.status === 400, `contraseña nueva igual a la actual -> 400 (obtenido ${r.status})`);
    r = await request('PUT', '/auth/contrasena', { actual: abogado.password, nueva: 'Cambiada12345' }, abogadoToken);
    ok(r.status === 204, `cambio de contraseña -> 204 (obtenido ${r.status})`);
    r = await request('GET', '/auth/profile', null, abogadoToken);
    ok(r.status === 401, `el token anterior al cambio ya no vale -> 401 (obtenido ${r.status})`);
    ok(!(await login({ email: abogado.email, password: abogado.password })), 'la contraseña anterior ya no entra');
    const tokenNuevo = await login({ email: abogado.email, password: 'Cambiada12345' });
    ok(!!tokenNuevo, 'login con la contraseña nueva');
    r = await request('GET', '/auth/profile', null, tokenNuevo);
    ok(r.status === 200, `el token nuevo funciona -> 200 (obtenido ${r.status})`);

    console.log('\n--- enlace de acceso (el admin no conoce la contraseña) ---');
    const tokenOtro = await login({ email: otro.email, password: otro.password });
    r = await request('PUT', `/usuarios/${otro.id}`, { password: 'ClaveDelAdmin123' }, adminToken);
    ok(r.status === 400, `el admin no puede cambiar la contraseña de otro -> 400 (obtenido ${r.status})`);
    const rutaEnlace = `/usuarios/${otro.id}/enlace-acceso`;
    r = await request('POST', rutaEnlace, null, tokenOtro);
    ok(r.status === 403, `un abogado no pide enlaces -> 403 (obtenido ${r.status})`);
    r = await request('POST', rutaEnlace);
    ok(r.status === 401, `sin token -> 401 (obtenido ${r.status})`);
    const primero = (await request('POST', rutaEnlace, null, adminToken)).data;
    const horas = (Date.parse(primero.caduca) - Date.now()) / 3600000;
    ok(primero.token.length === 43 && horas > 47.9 && horas <= 48, `enlace de 256 bits que caduca en 48 h (${horas.toFixed(2)})`);
    r = await request('GET', `/usuarios/${otro.id}`, null, adminToken);
    ok(!/enlace/i.test(Object.keys(r.data).join()) && !JSON.stringify(r.data).includes(primero.token), 'la cuenta no expone el enlace');
    r = await request('GET', '/auth/profile', null, tokenOtro);
    ok(r.status === 200, 'pedir un enlace no cierra la sesión del abogado');
    ok(!!(await login({ email: otro.email, password: otro.password })), 'ni cambia su contraseña');
    const enlace = (await request('POST', rutaEnlace, null, adminToken)).data;
    const definir = (token, nueva) => request('POST', '/auth/definir-contrasena', { token, nueva });
    r = await definir(primero.token, 'DelDueno12345');
    ok(r.status === 400 && r.data.codigo === 'enlace_invalido', `pedir otro enlace anula el anterior (obtenido ${r.status})`);
    r = await definir('inventado', 'DelDueno12345');
    ok(r.status === 400 && r.data.codigo === 'enlace_invalido', `un enlace inventado recibe la misma respuesta (obtenido ${r.status})`);
    r = await definir(enlace.token, 'Corta123');
    ok(r.status === 400 && r.data.codigo !== 'enlace_invalido', `contraseña de 8 caracteres -> 400 y el enlace no se gasta (obtenido ${r.status})`);
    const usos = await Promise.all([definir(enlace.token, 'DelDueno12345'), definir(enlace.token, 'DelDueno12345')]);
    ok(usos.map((x) => x.status).sort().join() === '204,400', `dos usos a la vez: solo uno vale (${usos.map((x) => x.status)})`);
    r = await request('GET', '/auth/profile', null, tokenOtro);
    ok(r.status === 401, `al usarlo se cierran las sesiones abiertas -> 401 (obtenido ${r.status})`);
    ok(!(await login({ email: otro.email, password: otro.password })), 'la contraseña anterior deja de valer');
    ok(!!(await login({ email: otro.email, password: 'DelDueno12345' })), 'la nueva entra');
    const caducado = (await request('POST', rutaEnlace, null, adminToken)).data;
    sql(`UPDATE usuarios SET reset_password_expires = reset_password_expires - interval '49 hours' WHERE id = '${otro.id}'`);
    r = await definir(caducado.token, 'OtraClave12345');
    ok(r.status === 400 && r.data.codigo === 'enlace_invalido', `un enlace caducado no vale (obtenido ${r.status})`);
    const suspendido = (await request('POST', rutaEnlace, null, adminToken)).data;
    await request('PUT', `/usuarios/${otro.id}`, { activo: false }, adminToken);
    r = await definir(suspendido.token, 'OtraClave12345');
    ok(r.status === 400, `una cuenta suspendida no puede usar su enlace (obtenido ${r.status})`);
    await request('PUT', `/usuarios/${otro.id}`, { activo: true }, adminToken);
    const nueva = await request('POST', '/usuarios', { nombreCompleto: 'ZZ Auth Nueva', email: `zz.auth.nueva.${Date.now()}@example.com` }, adminToken);
    if (nueva.data && nueva.data.id) creados.push(nueva.data.id);
    r = await request('POST', '/auth/login', { email: nueva.data.email, password: '!sin-definir' });
    ok(r.status === 401, `una cuenta sin estrenar no entra con nada -> 401 (obtenido ${r.status})`);

    console.log('\n--- límite de intentos (429) ---');
    const correoLimite = `zz.limite.${Date.now()}@example.com`;
    const estados = [];
    for (let i = 0; i < 7; i++) {
      r = await request('POST', '/auth/login', { email: correoLimite, password: 'incorrecta-123' });
      estados.push(r.status);
    }
    if (!estados.includes(429) && process.env.REQUIERE_429 !== '1') {
      console.log(`\u26a0\ufe0f  429 NO probado: la API no limitó (${estados.join(',')}); parece que la exención local (THROTTLE_EXCLUIR_LOCAL) está activa.`);
    } else {
      ok(estados.slice(0, 5).every((e) => e === 401) && estados[5] === 429 && estados[6] === 429, `login: 5 intentos fallidos y el sexto da 429 (${estados.join(',')})`);
      ok(r.data && r.data.message === 'Demasiados intentos. Espera un minuto.', `el 429 trae el mensaje esperado (${mensajeDe(r)})`);
      r = await request('POST', '/auth/login', { email: `otro.${correoLimite}`, password: 'incorrecta-123' });
      ok(r.status === 401, `otro correo desde la misma IP no queda bloqueado (obtenido ${r.status})`);
    }
    r = await request('GET', '/salud');
    ok(r.status === 200 && r.data.estado === 'ok' && r.data.bd === 'ok', `GET /salud es público -> estado ok, bd ok (obtenido ${r.status})`);
    // Con perfil de abogado: el estado de la IA es de quien la usa.
    const perfil = await request('POST', '/abogados', { nombre: 'ZZ Auth Perfil', usuarioId: otro.id }, adminToken);
    r = await request('GET', '/ia/estado', null, await login({ email: otro.email, password: 'DelDueno12345' }));
    if (perfil.data) await request('DELETE', `/abogados/${perfil.data.id}`, null, adminToken);
    ok(r.status === 200 && ['falso', 'gemini'].includes(r.data.proveedor) && typeof r.data.soloDatosFicticios === 'boolean', `GET /ia/estado -> ${JSON.stringify(r.data)}`);
    r = await request('GET', '/ia/estado');
    ok(r.status === 401, `GET /ia/estado sin token -> 401 (obtenido ${r.status})`);

    console.log('\n--- recuperación de contraseña retirada ---');
    for (const ruta of ['/auth/recuperar-contrasena', '/auth/restablecer-contrasena']) {
      r = await request('POST', ruta, { email: 'x@example.com' });
      ok(r.status === 404, `POST ${ruta} sin token -> 404 (retirada, obtenido ${r.status})`);
      r = await request('POST', ruta, { email: 'x@example.com' }, adminToken);
      ok(r.status === 404, `POST ${ruta} ya no existe -> 404 (obtenido ${r.status})`);
    }
  } finally {
    if (adminToken) {
      for (const id of creados) await request('DELETE', `/usuarios/${id}`, null, adminToken);
    }
  }

  console.log(fallos ? `\n\u274c ${fallos} comprobaciones fallaron` : '\n\ud83c\udf89 Todas las comprobaciones pasaron');
  process.exit(fallos ? 1 : 0);
}

main().catch((e) => {
  console.error('Error fatal:', e);
  process.exit(1);
});

