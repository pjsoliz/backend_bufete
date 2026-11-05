/**
 * scripts/crud-check.js
 * Verifica altas, cambios y bajas de los catálogos y la protección por rol.
 * Crea registros temporales "ZZ-CHECK ..." y un usuario asistente temporal; los elimina al terminar.
 * Uso (con el backend corriendo): node scripts/crud-check.js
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

async function login(credenciales) {
  const r = await request('POST', '/auth/login', credenciales);
  return r.data && r.data.access_token;
}

async function probarCatalogo(ruta, crear, cambio, adminToken, asistToken, extraListado = '') {
  console.log(`\n--- /${ruta} ---`);
  const base = `/${ruta}`;

  let r = await request('POST', base, crear);
  ok(r.status === 401, `POST sin token -> 401 (obtenido ${r.status})`);
  r = await request('POST', base, crear, asistToken);
  ok(r.status === 403, `POST como asistente -> 403 (obtenido ${r.status})`);
  r = await request('POST', base, {}, adminToken);
  ok(r.status === 400, `POST con cuerpo vacío -> 400 (obtenido ${r.status})`);
  r = await request('POST', base, crear, adminToken);
  const id = r.data && r.data.id;
  ok(r.status === 201 && !!id, `POST como admin -> 201 (obtenido ${r.status})`);
  if (!id) return;

  try {
    r = await request('GET', `${base}/${id}`, null, asistToken);
    ok(r.status === 200, `GET detalle como asistente -> 200 (obtenido ${r.status})`);
    r = await request('PUT', `${base}/${id}`, cambio, asistToken);
    ok(r.status === 403, `PUT como asistente -> 403 (obtenido ${r.status})`);
    r = await request('PUT', `${base}/${id}`, cambio, adminToken);
    const campo = Object.keys(cambio)[0];
    ok(r.status === 200 && r.data && r.data[campo] === cambio[campo], `PUT como admin -> 200 y cambia ${campo} (obtenido ${r.status})`);
    r = await request('GET', `${base}?activo=true${extraListado}`, null, adminToken);
    ok(Array.isArray(r.data) && r.data.some((x) => x.id === id), 'filtro activo=true incluye el registro');
    r = await request('GET', `${base}?activo=false${extraListado}`, null, adminToken);
    ok(Array.isArray(r.data) && !r.data.some((x) => x.id === id), 'filtro activo=false lo excluye');
    r = await request('DELETE', `${base}/${id}`, null, asistToken);
    ok(r.status === 403, `DELETE como asistente -> 403 (obtenido ${r.status})`);
  } finally {
    r = await request('DELETE', `${base}/${id}`, null, adminToken);
    ok(r.status === 200, `DELETE como admin -> 200 (obtenido ${r.status})`);
    r = await request('GET', `${base}/${id}`, null, adminToken);
    ok(r.status === 404, `GET tras borrar -> 404 (obtenido ${r.status})`);
  }
}

async function main() {
  const adminToken = await login(ADMIN);
  if (!adminToken) {
    console.error('❌ No se pudo iniciar sesión como admin');
    process.exit(1);
  }

  const email = `zz.check.${Date.now()}@example.com`;
  const password = 'Check12345';
  let r = await request(
    'POST',
    '/usuarios',
    { nombreCompleto: 'ZZ Check Asistente', email, password, rol: 'asistente_legal' },
    adminToken,
  );
  const userId = r.data && r.data.id;
  ok(r.status === 201 && !!userId, `crear usuario asistente temporal -> 201 (obtenido ${r.status})`);

  let areaId = null;
  try {
    const asistToken = userId ? await login({ email, password }) : null;
    ok(!!asistToken, 'login del asistente temporal');
    if (!asistToken) return;

    await probarCatalogo(
      'oficinas',
      { nombre: 'ZZ-CHECK oficina', direccion: 'Calle de prueba 1', telefono: '0000000' },
      { nombre: 'ZZ-CHECK oficina editada' },
      adminToken,
      asistToken,
    );
    await probarCatalogo(
      'areas-derecho',
      { nombre: 'ZZ-CHECK area', descripcion: 'Area de prueba', color: '#000000' },
      { nombre: 'ZZ-CHECK area editada' },
      adminToken,
      asistToken,
    );
    await probarCatalogo(
      'tipos-cita',
      { nombre: 'ZZ-CHECK tipo de cita', descripcion: 'Prueba', duracionEstimadaMinutos: 30 },
      { nombre: 'ZZ-CHECK tipo de cita editado' },
      adminToken,
      asistToken,
    );

    r = await request('POST', '/areas-derecho', { nombre: 'ZZ-CHECK area padre' }, adminToken);
    areaId = r.data && r.data.id;
    if (areaId) {
      await probarCatalogo(
        'tipos-caso',
        { areaDerechoId: areaId, nombre: 'ZZ-CHECK tipo de caso' },
        { nombre: 'ZZ-CHECK tipo de caso editado' },
        adminToken,
        asistToken,
        `&areaDerechoId=${areaId}`,
      );
    } else {
      ok(false, 'no se pudo crear el área padre para tipos-caso');
    }
  } finally {
    if (areaId) await request('DELETE', `/areas-derecho/${areaId}`, null, adminToken);
    if (userId) await request('DELETE', `/usuarios/${userId}`, null, adminToken);
  }

  console.log(fallos ? `\n❌ ${fallos} comprobaciones fallaron` : '\n🎉 Todas las comprobaciones pasaron');
  process.exit(fallos ? 1 : 0);
}

main().catch((e) => {
  console.error('Error fatal:', e);
  process.exit(1);
});