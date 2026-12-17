/**
 * scripts/crud-check-auth.js
 * Verifica login, perfil, logout, registro y recuperación de contraseña.
 * Crea usuarios temporales "ZZ Auth ..." y los elimina al terminar.
 * Uso (con el backend corriendo):
 *   node scripts/crud-check-auth.js            -> comprobaciones automáticas
 *   node scripts/crud-check-auth.js --reset    -> además, el flujo completo de recuperación (interactivo)
 *   node scripts/crud-check-auth.js --despues  -> exige que las respuestas ya NO incluyan el campo password
 */
const http = require('http');
const readline = require('readline');

const BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000/api';
const ADMIN = {
  email: process.env.SMOKE_EMAIL || 'admin@bufete.com',
  password: process.env.SMOKE_PASSWORD || 'admin123',
};
const DESPUES = process.argv.includes('--despues');
const RESET = process.argv.includes('--reset');

function request(method, endpoint, body, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(BASE_URL + endpoint);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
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

function preguntar(texto) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(texto, (respuesta) => {
      rl.close();
      resolve(respuesta.trim());
    }),
  );
}

function revisarPassword(data, contexto) {
  const hay = !!(data && 'password' in data);
  if (!hay) return ok(true, `${contexto} no devuelve el campo password`);
  if (DESPUES) return ok(false, `${contexto} NO debe devolver el campo password`);
  console.log(`\u26a0\ufe0f  AVISO (ya existía antes): ${contexto} devuelve el campo password (hash).`);
}

async function crearUsuario(adminToken, extra = {}) {
  const sufijo = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `zz.auth.${sufijo}@example.com`;
  const password = 'Check12345';
  const r = await request('POST', '/usuarios', { nombreCompleto: 'ZZ Auth Check', email, password, ...extra }, adminToken);
  return { id: r.data && r.data.id, email, password, status: r.status, data: r.data };
}

async function flujoReset(adminToken, creados) {
  console.log('\n--- flujo completo de recuperación (interactivo) ---');
  const u = await crearUsuario(adminToken);
  if (u.id) creados.push(u.id);
  ok(u.status === 201, `crear usuario temporal -> 201 (obtenido ${u.status})`);

  let r = await request('POST', '/auth/recuperar-contrasena', { email: u.email });
  ok(r.status === 200, `solicitar recuperación -> 200 (obtenido ${r.status})`);
  console.log(`\nMira la terminal del backend: debe aparecer el token de recuperación para ${u.email}.`);
  const token = await preguntar('Pega aquí SOLO el token (64 caracteres) y presiona Enter: ');

  r = await request('POST', '/auth/restablecer-contrasena', { token, nuevaContrasena: 'Nueva12345' });
  ok(r.status === 200 && mensajeDe(r) === 'Contraseña restablecida exitosamente', `restablecer con el token -> 200 (obtenido ${r.status})`);
  ok(!!(await login({ email: u.email, password: 'Nueva12345' })), 'login con la contraseña nueva funciona');
  ok(!(await login({ email: u.email, password: u.password })), 'la contraseña anterior ya no funciona');
  r = await request('POST', '/auth/restablecer-contrasena', { token, nuevaContrasena: 'Otra123456' });
  ok(r.status === 400, `el token no se puede reutilizar -> 400 (obtenido ${r.status})`);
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

    const inactivo = await crearUsuario(adminToken, { activo: false });
    if (inactivo.id) creados.push(inactivo.id);
    ok(inactivo.status === 201, `crear usuario inactivo temporal -> 201 (obtenido ${inactivo.status})`);
    r = await request('POST', '/auth/login', { email: inactivo.email, password: inactivo.password });
    ok(r.status === 401 && mensajeDe(r) === 'Usuario inactivo', `usuario inactivo -> 401 con su mensaje (obtenido ${r.status})`);

    const abogado = await crearUsuario(adminToken);
    if (abogado.id) creados.push(abogado.id);
    ok(abogado.status === 201, `crear abogado temporal -> 201 (obtenido ${abogado.status})`);
    revisarPassword(abogado.data, 'POST /usuarios');
    const abogadoToken = await login({ email: abogado.email, password: abogado.password });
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

    console.log('\n--- registro ---');
    const nuevo = {
      nombreCompleto: 'ZZ Auth Registro',
      email: `zz.auth.reg.${Date.now()}@example.com`,
      password: 'Check12345',
    };
    r = await request('POST', '/auth/register', nuevo);
    ok(r.status === 401, `registro sin token -> 401 (obtenido ${r.status})`);
    r = await request('POST', '/auth/register', nuevo, abogadoToken);
    ok(r.status === 403, `registro como abogado -> 403 (obtenido ${r.status})`);
    r = await request('POST', '/auth/register', {}, adminToken);
    ok(r.status === 400, `registro con cuerpo vacío -> 400 (obtenido ${r.status})`);
    r = await request('POST', '/auth/register', nuevo, adminToken);
    const regId = r.data && r.data.usuario && r.data.usuario.id;
    if (regId) creados.push(regId);
    ok(r.status === 201 && mensajeDe(r) === 'Usuario registrado exitosamente' && !!regId, `registro como admin -> 201 con su mensaje (obtenido ${r.status})`);
    revisarPassword(r.data && r.data.usuario, 'POST /auth/register');
    r = await request('POST', '/auth/register', nuevo, adminToken);
    ok(r.status === 409 && mensajeDe(r) === 'El email ya está registrado', `registro con email repetido -> 409 (obtenido ${r.status})`);

    console.log('\n--- recuperación de contraseña ---');
    const textoRecuperar = 'Si el correo existe, recibirás instrucciones para restablecer tu contraseña';
    r = await request('POST', '/auth/recuperar-contrasena', { email: 'no.existe@example.com' });
    ok(r.status === 200 && mensajeDe(r) === textoRecuperar, `recuperar con email desconocido -> 200 con el mismo mensaje (obtenido ${r.status})`);
    r = await request('POST', '/auth/recuperar-contrasena', { email: abogado.email });
    ok(r.status === 200 && mensajeDe(r) === textoRecuperar, `recuperar con email real -> 200 con el mismo mensaje (obtenido ${r.status})`);
    r = await request('POST', '/auth/recuperar-contrasena', { email: 'no-es-email' });
    ok(r.status === 400, `recuperar con email inválido -> 400 (obtenido ${r.status})`);
    r = await request('POST', '/auth/restablecer-contrasena', { token: 'token-invalido', nuevaContrasena: 'Nueva12345' });
    ok(r.status === 400 && mensajeDe(r) === 'Token inválido o expirado', `restablecer con token inválido -> 400 con su mensaje (obtenido ${r.status})`);
    r = await request('POST', '/auth/restablecer-contrasena', { token: 'x', nuevaContrasena: '1' });
    ok(r.status === 400, `restablecer con contraseña corta -> 400 (obtenido ${r.status})`);

    if (RESET) await flujoReset(adminToken, creados);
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

