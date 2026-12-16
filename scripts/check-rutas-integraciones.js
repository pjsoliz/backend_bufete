/**
 * scripts/check-rutas-integraciones.js
 * Comprueba que GET /citas/proximas-hora no quede tapada por GET /citas/:id. Solo lectura.
 * Uso (con el backend corriendo): node scripts/check-rutas-integraciones.js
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

const resumen = (r) => {
  if (Array.isArray(r.data)) return `${r.status} (lista de ${r.data.length})`;
  return `${r.status} ${JSON.stringify(r.data).slice(0, 140)}`;
};

async function main() {
  const login = await request('POST', '/auth/login', ADMIN);
  const token = login.data && login.data.access_token;
  if (!token) {
    console.error('❌ No se pudo iniciar sesión como admin');
    process.exit(1);
  }

  const control = await request('GET', '/citas/abc', null, token);
  const sinToken = await request('GET', '/citas/proximas-hora');
  const conToken = await request('GET', '/citas/proximas-hora', null, token);

  console.log(`Control: GET /citas/abc (admin)        -> ${resumen(control)}`);
  console.log(`GET /citas/proximas-hora (sin token)   -> ${resumen(sinToken)}`);
  console.log(`GET /citas/proximas-hora (admin)       -> ${resumen(conToken)}`);

  const tapada = conToken.status === control.status && JSON.stringify(conToken.data) === JSON.stringify(control.data);
  console.log(
    tapada
      ? '\n❌ proximas-hora responde igual que /citas/:id: está TAPADA por esa ruta.'
      : '\n✅ proximas-hora no responde como /citas/:id: llega a su propio controlador.',
  );
}

main().catch((e) => {
  console.error('Error fatal:', e);
  process.exit(1);
});