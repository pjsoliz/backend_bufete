/**
 * scripts/crud-check-personas.js
 * Verifica clientes, abogados y usuarios: altas, cambios, bajas, roles y errores esperados.
 * Crea registros temporales "ZZ-CHECK ..." y un usuario abogado temporal; los elimina al terminar.
 * Uso (con el backend corriendo): node scripts/crud-check-personas.js
 */
const http = require('http');

const BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000/api';
const ADMIN = {
  email: process.env.SMOKE_EMAIL || 'admin@bufete.com',
  password: process.env.SMOKE_PASSWORD || 'admin123',
};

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
  console.log(`${condicion ? '✅' : '❌'} ${mensaje}`);
  if (!condicion) fallos++;
}

const mensajeDe = (r) => {
  const m = r.data && r.data.message;
  return Array.isArray(m) ? m.join(' | ') : m || '';
};
const incluye = (r, id) => Array.isArray(r.data) && r.data.some((x) => x.id === id);

async function login(credenciales) {
  const r = await request('POST', '/auth/login', credenciales);
  return r.data && r.data.access_token;
}

const { abrirCuenta } = require('./lib/comun');

async function probarClientes(adminToken, abogadoToken) {
  console.log('\n--- /clientes ---');
  const base = '/clientes';
  const nuevo = {
    nombreCompleto: 'ZZ-CHECK cliente',
    telefono: '0000000',
    email: 'zz.check.cliente@example.com',
  };

  let r = await request('POST', base, nuevo);
  ok(r.status === 401, `POST sin token -> 401 (obtenido ${r.status})`);
  r = await request('POST', base, { ...nuevo, plataforma: 'panel_web' }, abogadoToken);
  ok(r.status === 400, `POST con plataforma (ya no existe) -> 400 (obtenido ${r.status})`);
  r = await request('POST', base, {}, abogadoToken);
  ok(r.status === 400, `POST con cuerpo vacío -> 400 (obtenido ${r.status})`);
  r = await request('POST', base, { ...nuevo, email: 'no-es-email' }, abogadoToken);
  ok(r.status === 400 && mensajeDe(r).includes('El email debe ser válido'), `POST con email inválido -> 400 con su mensaje (obtenido ${r.status})`);
  r = await request('POST', base, nuevo, abogadoToken);
  const id = r.data && r.data.id;
  ok(r.status === 201 && !!id, `POST como abogado -> 201 (obtenido ${r.status})`);
  if (!id) return;

  try {
    r = await request('GET', `${base}/${id}`, null, abogadoToken);
    ok(r.status === 200 && r.data && Array.isArray(r.data.citas), `GET detalle -> 200 e incluye citas (obtenido ${r.status})`);
    r = await request('GET', `${base}?busqueda=ZZ-CHECK`, null, abogadoToken);
    ok(incluye(r, id), 'búsqueda por nombre lo encuentra');
    r = await request('GET', `${base}?busqueda=zz-check CLIENTE`, null, abogadoToken);
    ok(incluye(r, id), 'la búsqueda no distingue mayúsculas');
    r = await request('GET', `${base}?busqueda=%25`, null, abogadoToken);
    ok(r.status === 200 && Array.isArray(r.data) && !incluye(r, id), 'buscar "%" es literal: no devuelve todo');
    r = await request('GET', `${base}?busqueda=ZZ_CHECK`, null, abogadoToken);
    ok(r.status === 200 && !incluye(r, id), 'buscar con "_" es literal: no hace de comodín');

    // Duplicados (misma CI o mismo teléfono del mismo abogado)
    r = await request('POST', base, { nombreCompleto: 'ZZ-CHECK homónimo', telefono: nuevo.telefono }, abogadoToken);
    ok(
      r.status === 409 && r.data.codigo === 'cliente_posible_duplicado' && Array.isArray(r.data.candidatos) &&
        r.data.candidatos.some((c) => c.id === id && ['id', 'nombreCompleto', 'ci', 'telefono'].every((k) => k in c)),
      `mismo teléfono -> 409 cliente_posible_duplicado con candidatos (obtenido ${r.status})`,
    );
    r = await request('PUT', `${base}/${id}`, { ci: 'ZZ99887766' }, abogadoToken);
    ok(r.status === 200, 'se le pone una CI al cliente de prueba');
    r = await request('POST', base, { nombreCompleto: 'ZZ-CHECK otro', ci: 'zz99887766' }, abogadoToken);
    ok(r.status === 409 && r.data.codigo === 'cliente_posible_duplicado', `misma CI (sin distinguir mayúsculas) -> 409 (obtenido ${r.status})`);
    r = await request('POST', base, { nombreCompleto: 'ZZ-CHECK forzado', telefono: nuevo.telefono, forzar: true }, abogadoToken);
    const forzadoId = r.data && r.data.id;
    ok(r.status === 201 && !!forzadoId && !('forzar' in r.data), `con forzar:true se crea igual -> 201 (obtenido ${r.status})`);
    if (forzadoId) await request('DELETE', `${base}/${forzadoId}?definitivo=true`, null, abogadoToken);
    r = await request('POST', base, { nombreCompleto: 'ZZ-CHECK sin datos repetidos', telefono: '0000001' }, abogadoToken);
    ok(r.status === 201, `teléfono distinto -> 201 (obtenido ${r.status})`);
    if (r.data && r.data.id) await request('DELETE', `${base}/${r.data.id}?definitivo=true`, null, abogadoToken);
    r = await request('PUT', `${base}/${id}`, { nombreCompleto: 'ZZ-CHECK cliente editado' }, abogadoToken);
    ok(r.status === 200 && r.data && r.data.nombreCompleto === 'ZZ-CHECK cliente editado', `PUT como abogado -> 200 y cambia el nombre (obtenido ${r.status})`);
  } finally {
    r = await request('DELETE', `${base}/${id}?definitivo=true`, null, adminToken);
    ok(r.status === 403, `DELETE como admin -> 403 (obtenido ${r.status})`);
    r = await request('DELETE', `${base}/${id}?definitivo=true`, null, abogadoToken);
    ok(r.status === 200, `DELETE del dueño -> 200 (obtenido ${r.status})`);
    r = await request('GET', `${base}/${id}`, null, abogadoToken);
    ok(r.status === 404 && mensajeDe(r) === `Cliente con ID ${id} no encontrado`, `GET tras borrar -> 404 con su mensaje (obtenido ${r.status})`);
  }
}

async function probarAbogados(adminToken, abogadoToken) {
  console.log('\n--- /abogados ---');
  const base = '/abogados';
  const nuevo = { nombre: 'ZZ-CHECK abogado', especialidad: 'ZZ-CHECK', email: 'zz.check.abogado@example.com' };

  let r = await request('POST', base, nuevo);
  ok(r.status === 401, `POST sin token -> 401 (obtenido ${r.status})`);
  r = await request('POST', base, nuevo, abogadoToken);
  ok(r.status === 403, `POST como abogado -> 403 (obtenido ${r.status})`);
  r = await request('POST', base, {}, adminToken);
  ok(r.status === 400, `POST con cuerpo vacío -> 400 (obtenido ${r.status})`);
  r = await request('POST', base, nuevo, adminToken);
  const id = r.data && r.data.id;
  ok(r.status === 201 && !!id, `POST como admin -> 201 (obtenido ${r.status})`);
  if (!id) return;

  try {
    r = await request('GET', `${base}/${id}`, null, abogadoToken);
    ok(r.status === 404, `GET de otra ficha como abogado -> 404 (obtenido ${r.status})`);
    r = await request('GET', base, null, abogadoToken);
    ok(r.status === 200 && r.data.length === 1 && !incluye(r, id), 'un abogado solo recibe su propia ficha');
    r = await request('GET', `${base}?busqueda=ZZ-CHECK`, null, adminToken);
    ok(incluye(r, id), 'búsqueda por nombre/especialidad lo encuentra');
    r = await request('PUT', `${base}/${id}`, { nombre: 'ZZ-CHECK abogado editado' }, abogadoToken);
    ok(r.status === 403, `PUT como abogado -> 403 (obtenido ${r.status})`);
    r = await request('PUT', `${base}/${id}`, { nombre: 'ZZ-CHECK abogado editado' }, adminToken);
    ok(r.status === 200 && r.data && r.data.nombre === 'ZZ-CHECK abogado editado', `PUT como admin -> 200 y cambia el nombre (obtenido ${r.status})`);
    r = await request('GET', `${base}?activo=true`, null, adminToken);
    ok(incluye(r, id), 'filtro activo=true lo incluye');
    r = await request('GET', `${base}?activo=false`, null, adminToken);
    ok(Array.isArray(r.data) && !incluye(r, id), 'filtro activo=false lo excluye');
    r = await request('DELETE', `${base}/${id}`, null, abogadoToken);
    ok(r.status === 403, `DELETE como abogado -> 403 (obtenido ${r.status})`);
  } finally {
    r = await request('DELETE', `${base}/${id}`, null, adminToken);
    ok(r.status === 200, `DELETE como admin -> 200 (obtenido ${r.status})`);
    r = await request('GET', `${base}/${id}`, null, adminToken);
    ok(r.status === 404 && mensajeDe(r) === `Abogado con ID ${id} no encontrado`, `GET tras borrar -> 404 con su mensaje (obtenido ${r.status})`);
  }
}

async function probarUsuarios(adminToken, abogadoToken) {
  console.log('\n--- /usuarios ---');
  const base = '/usuarios';
  const sufijo = Date.now();
  const email = `zz.check.u.${sufijo}@example.com`;
  const nuevo = { nombreCompleto: 'ZZ-CHECK usuario', email };

  let r = await request('GET', base);
  ok(r.status === 401, `GET sin token -> 401 (obtenido ${r.status})`);
  r = await request('GET', base, null, abogadoToken);
  ok(r.status === 403, `GET como abogado -> 403 (obtenido ${r.status})`);
  r = await request('POST', base, nuevo, abogadoToken);
  ok(r.status === 403, `POST como abogado -> 403 (obtenido ${r.status})`);
  r = await request('POST', base, {}, adminToken);
  ok(r.status === 400, `POST con cuerpo vacío -> 400 (obtenido ${r.status})`);
  r = await request('POST', base, { ...nuevo, email: `zz.check.admin.${sufijo}@example.com`, rol: 'admin' }, adminToken);
  ok(
    r.status === 403 && mensajeDe(r) === 'No se puede crear un usuario con rol Administrador',
    `POST con rol admin -> 403 con su mensaje (obtenido ${r.status})`,
  );

  r = await request('POST', base, nuevo, adminToken);
  const id = r.data && r.data.id;
  ok(r.status === 201 && !!id, `POST como admin -> 201 (obtenido ${r.status})`);
  if (r.data && 'password' in r.data) {
    console.log('⚠️  AVISO (ya existía antes): la respuesta de POST /usuarios incluye el campo password (hash).');
  }
  if (!id) return;

  try {
    r = await request('POST', base, nuevo, adminToken);
    ok(r.status === 409 && mensajeDe(r) === 'El email ya está registrado', `POST con email repetido -> 409 con su mensaje (obtenido ${r.status})`);
    r = await request('GET', `${base}/${id}`, null, adminToken);
    ok(r.status === 200 && r.data && !('password' in r.data), `GET detalle -> 200 sin password (obtenido ${r.status})`);
    r = await request('GET', `${base}/${id}`, null, abogadoToken);
    ok(r.status === 403, `GET detalle como abogado -> 403 (obtenido ${r.status})`);
    r = await request('GET', `${base}?busqueda=zz.check.u.${sufijo}`, null, adminToken);
    ok(incluye(r, id) && r.data.every((x) => !('password' in x)), 'búsqueda por email lo encuentra y sin password');
    r = await request('GET', `${base}?activo=false`, null, adminToken);
    ok(Array.isArray(r.data) && !incluye(r, id), 'filtro activo=false lo excluye');
    r = await request('PUT', `${base}/${id}`, { nombreCompleto: 'ZZ-CHECK usuario editado' }, adminToken);
    ok(
      r.status === 200 && r.data && r.data.nombreCompleto === 'ZZ-CHECK usuario editado' && !('password' in r.data),
      `PUT -> 200, cambia el nombre y sin password (obtenido ${r.status})`,
    );
    r = await request('PUT', `${base}/${id}`, { email: ADMIN.email }, adminToken);
    ok(r.status === 409 && mensajeDe(r) === 'El email ya está registrado', `PUT con email ajeno -> 409 (obtenido ${r.status})`);
    r = await request('PUT', `${base}/${id}`, { password: 'Nueva12345' }, adminToken);
    ok(r.status === 400, `PUT con contraseña -> 400: el admin no la fija (obtenido ${r.status})`);
    await abrirCuenta(adminToken, id, 'Nueva12345');
    ok(!!(await login({ email, password: 'Nueva12345' })), 'su dueño la define con el enlace y entra');
    r = await request('DELETE', `${base}/${id}`, null, abogadoToken);
    ok(r.status === 403, `DELETE como abogado -> 403 (obtenido ${r.status})`);
  } finally {
    r = await request('DELETE', `${base}/${id}`, null, adminToken);
    ok(r.status === 200 && mensajeDe(r) === 'Usuario eliminado exitosamente', `DELETE como admin -> 200 con su mensaje (obtenido ${r.status})`);
    r = await request('GET', `${base}/${id}`, null, adminToken);
    ok(r.status === 404 && mensajeDe(r) === `Usuario con ID ${id} no encontrado`, `GET tras borrar -> 404 con su mensaje (obtenido ${r.status})`);
  }
}

async function main() {
  const adminToken = await login(ADMIN);
  if (!adminToken) {
    console.error('❌ No se pudo iniciar sesión como admin');
    process.exit(1);
  }

  const email = `zz.check.abogado.${Date.now()}@example.com`;
  const password = 'Check12345';
  const r = await request(
    'POST',
    '/usuarios',
    { nombreCompleto: 'ZZ Check Abogado', email, rol: 'abogado' },
    adminToken,
  );
  const userId = r.data && r.data.id;
  ok(r.status === 201 && !!userId, `crear usuario abogado temporal -> 201 (obtenido ${r.status})`);

  if (userId) await abrirCuenta(adminToken, userId, password);

  // Sin perfil vinculado, un usuario abogado no puede operar con clientes
  const perfil = await request('POST', '/abogados', { nombre: 'ZZ-CHECK perfil', usuarioId: userId }, adminToken);
  const perfilId = perfil.data && perfil.data.id;
  ok(perfil.status === 201 && !!perfilId, `crear perfil de abogado vinculado -> 201 (obtenido ${perfil.status})`);

  try {
    const abogadoToken = userId ? await login({ email, password }) : null;
    ok(!!abogadoToken, 'login del abogado temporal');
    if (abogadoToken) {
      await probarClientes(adminToken, abogadoToken);
      await probarAbogados(adminToken, abogadoToken);
      await probarUsuarios(adminToken, abogadoToken);
    }
  } finally {
    if (perfilId) await request('DELETE', `/abogados/${perfilId}`, null, adminToken);
    if (userId) await request('DELETE', `/usuarios/${userId}`, null, adminToken);
  }

  console.log(fallos ? `\n❌ ${fallos} comprobaciones fallaron` : '\n🎉 Todas las comprobaciones pasaron');
  process.exit(fallos ? 1 : 0);
}

main().catch((e) => {
  console.error('Error fatal:', e);
  process.exit(1);
});