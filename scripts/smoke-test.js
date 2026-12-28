/**
 * scripts/smoke-test.js
 * Prueba de humo contra http://localhost:3000/api (Node nativo, sin dependencias).
 *   node scripts/smoke-test.js            -> genera docs/smoke.baseline.json (solo si TODO pasa)
 *   node scripts/smoke-test.js --compare  -> compara contra el baseline
 * Requiere: backend corriendo, datos de ejemplo (scripts/seed-dev.js) y un abogado con cliente y cita
 * (SMOKE_ABOGADO_EMAIL y SMOKE_ABOGADO_PASSWORD; por defecto, scripts/cuenta-demo.js).
 * Solo lectura, salvo 3 POST /citas que deben ser rechazados (400) por validación.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000/api';
const BASELINE_PATH = path.join(__dirname, '..', 'docs', 'smoke.baseline.json');
const COMPARE = process.argv.includes('--compare');
const ADMIN = {
  email: process.env.SMOKE_EMAIL || 'admin@bufete.com',
  password: process.env.SMOKE_PASSWORD || 'admin123',
};
/** Los expedientes solo los ve su abogado: por defecto, la cuenta de scripts/cuenta-demo.js. */
const ABOGADO = {
  email: process.env.SMOKE_ABOGADO_EMAIL || 'demo.abogado@example.com',
  password: process.env.SMOKE_ABOGADO_PASSWORD || 'DemoLocal2026',
};
const UUID_FALSO = '11111111-1111-4111-8111-111111111111';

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

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function merge(a, b) {
  if (a === undefined || a === 'empty') return b;
  if (b === undefined || b === 'empty') return a;
  if (a === b) return a;
  if (typeof a === 'string' && typeof b === 'string') {
    return [...new Set([...a.split('|'), ...b.split('|')])].sort().join('|');
  }
  if (isObj(a) && isObj(b)) {
    const out = {};
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      out[k] = merge(a[k], b[k]);
    }
    return out;
  }
  if (a === 'null' && isObj(b)) return { ...b, __nullable: true };
  if (b === 'null' && isObj(a)) return { ...a, __nullable: true };
  return 'mixed';
}

// Estructura (nombres y tipos de campos), sin valores reales.
function schemaOf(v) {
  if (Array.isArray(v)) {
    let merged;
    for (const item of v.slice(0, 50)) merged = merge(merged, schemaOf(item));
    return { __array: merged === undefined ? 'empty' : merged };
  }
  if (isObj(v)) {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = schemaOf(v[k]);
    return out;
  }
  return v === null ? 'null' : typeof v;
}

function diff(cur, base, p = '') {
  const out = [];
  if (isObj(cur) && isObj(base)) {
    for (const k of Object.keys(base)) {
      if (!(k in cur)) out.push(`falta ${p}.${k}`);
      else out.push(...diff(cur[k], base[k], `${p}.${k}`));
    }
    for (const k of Object.keys(cur)) if (!(k in base)) out.push(`campo nuevo ${p}.${k}`);
  } else if (JSON.stringify(cur) !== JSON.stringify(base)) {
    out.push(`distinto en ${p || 'raíz'}: base=${JSON.stringify(base)} actual=${JSON.stringify(cur)}`);
  }
  return out;
}

const fmt = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function futureDate(minDays, accept) {
  const d = new Date();
  d.setDate(d.getDate() + minDays);
  while (!accept(d.getDay())) d.setDate(d.getDate() + 1);
  return fmt(d);
}
const saturday = () => futureDate(3, (dow) => dow === 6);

async function run() {
  console.log(`SMOKE TEST contra ${BASE_URL} | modo: ${COMPARE ? 'COMPARE' : 'GENERAR BASELINE'}\n`);
  const results = [];
  const failures = [];

  async function check(id, label, method, endpoint, opts = {}) {
    const { body = null, token = null, expect = 200, requireData = false } = opts;
    let res;
    try {
      res = await request(method, endpoint, body, token);
    } catch (e) {
      failures.push(`${id}: error de red (${e.message})`);
      console.log(`💥 ${id}`);
      return null;
    }
    const okStatus = expect === '2xx' ? res.status >= 200 && res.status < 300 : res.status === expect;
    const vacia = Array.isArray(res.data) && res.data.length === 0;
    if (!okStatus) failures.push(`${id}: status ${res.status}, esperado ${expect}`);
    if (requireData && vacia) failures.push(`${id}: lista vacía (¿falta cargar el seed?)`);
    if (!requireData && vacia) console.log(`   ⚠️  ${id}: respuesta vacía, la comparación no verá sus campos`);
    console.log(`${okStatus && !(requireData && vacia) ? '✅' : '❌'} ${id} (${res.status})`);
    const entry = { id, method, endpoint: label, statusCode: res.status, schema: schemaOf(res.data) };
    if (res.status >= 400 && res.data && res.data.message) {
      entry.message = Array.isArray(res.data.message) ? res.data.message.join(' | ') : res.data.message;
    }
    results.push(entry);
    return res;
  }

  const login = await check('auth_login', '/auth/login', 'POST', '/auth/login', { body: ADMIN });
  const token = login && login.data && login.data.access_token;

  const loginAbogado = token ? await check('auth_login_abogado', '/auth/login', 'POST', '/auth/login', { body: ABOGADO }) : null;
  const suyo = loginAbogado && loginAbogado.data && loginAbogado.data.access_token;

  if (token && suyo) {
    const primero = async (id, ruta, exigir = true, conToken = token) => {
      const r = await check(id, ruta, 'GET', ruta, { token: conToken, requireData: exigir });
      return r && Array.isArray(r.data) ? r.data[0] : undefined;
    };
    await check('auth_profile', '/auth/profile', 'GET', '/auth/profile', { token });
    const usuario = await primero('usuarios_lista', '/usuarios');
    const cliente = await primero('clientes_lista', '/clientes', true, suyo);
    const abogado = await primero('abogados_lista', '/abogados');
    const oficina = await primero('oficinas_lista', '/oficinas', false);
    const area = await primero('areas_derecho_lista', '/areas-derecho');
    await primero('tipos_caso_lista', '/tipos-caso');
    await primero('tipos_cita_lista', '/tipos-cita', false);
    const cita = await primero('citas_lista', '/citas', true, suyo);

    await check('citas_filtro_estado', '/citas?estado=pendiente', 'GET', '/citas?estado=pendiente', { token: suyo });
    await check('citas_filtro_fechas', '/citas?fechaInicio&fechaFin', 'GET', '/citas?fechaInicio=2020-01-01&fechaFin=2035-12-31', { token: suyo, requireData: true });

    const porId = (id, base, item, conToken = token) => {
      if (!item) {
        failures.push(`${id}: sin elemento de ejemplo`);
        return null;
      }
      return check(id, `${base}/:id`, 'GET', `${base}/${item.id}`, { token: conToken });
    };
    await porId('usuarios_detalle', '/usuarios', usuario);
    await porId('clientes_detalle', '/clientes', cliente, suyo);
    await porId('abogados_detalle', '/abogados', abogado);
    if (oficina) await porId('oficinas_detalle', '/oficinas', oficina);
    await porId('citas_detalle', '/citas', cita, suyo);
    if (cita) {
      await check('citas_por_cliente', '/citas/cliente/:id', 'GET', `/citas/cliente/${cita.clienteId}`, { token: suyo, requireData: true });
      await check('citas_por_abogado', '/citas/abogado/:id', 'GET', `/citas/abogado/${cita.abogadoId}`, { token: suyo, requireData: true });
    }

    for (const r of ['areas-mas-solicitadas']) {
      await check(`reportes_${r}`, `/reportes/${r}`, 'GET', `/reportes/${r}`, { token: suyo });
    }
    await check('reportes_estadisticas_mes', '/reportes/estadisticas-mes', 'GET', '/reportes/estadisticas-mes?mes=5&anio=2026', { token: suyo });
    await check('reportes_plataforma', '/reportes/plataforma', 'GET', '/reportes/plataforma', { token });

    // El administrador no accede a los expedientes.
    for (const r of ['clientes', 'casos', 'citas']) {
      await check(`admin_sin_${r}`, `/${r}`, 'GET', `/${r}`, { token, expect: 403 });
    }

    // Deben ser rechazadas por validación (400) ANTES de guardar nada.
    if (cliente && cita && area) {
      const base = { clienteId: cliente.id, abogadoId: cita.abogadoId, areaDerechoId: area.id, hora: '10:00' };
      await check('error_cita_fecha_pasada', '/citas', 'POST', '/citas', { token: suyo, body: { ...base, fecha: '2020-01-01' }, expect: 400 });
      await check('error_cita_mas_60_dias', '/citas', 'POST', '/citas', { token: suyo, body: { ...base, fecha: '2035-01-01' }, expect: 400 });
      await check('error_cita_fin_de_semana', '/citas', 'POST', '/citas', { token: suyo, body: { ...base, fecha: saturday() }, expect: 400 });
    }
    await check('error_cliente_inexistente', '/clientes/:id', 'GET', `/clientes/${UUID_FALSO}`, { token: suyo, expect: 404 });
  }

  await check('error_login_clave_incorrecta', '/auth/login', 'POST', '/auth/login', {
    body: { email: ADMIN.email, password: 'clave_incorrecta_123' },
    expect: 401,
  });
  await check('error_sin_token', '/usuarios', 'GET', '/usuarios', { expect: 401 });
  await check('error_login_body_invalido', '/auth/login', 'POST', '/auth/login', {
    body: { email: 'no-es-email', password: '1' },
    expect: 400,
  });

  console.log(`\nPruebas ejecutadas: ${results.length}`);

  if (failures.length) {
    console.error('\n❌ FALLOS:\n' + failures.map((f) => ' - ' + f).join('\n'));
    if (!COMPARE) console.error('\nNo se escribió el baseline.');
    process.exit(1);
  }

  if (!COMPARE) {
    fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(results, null, 2), 'utf8');
    console.log(`\n✅ Baseline guardado en ${BASELINE_PATH}`);
    return;
  }

  if (!fs.existsSync(BASELINE_PATH)) {
    console.error(`❌ No existe el baseline: ${BASELINE_PATH}`);
    process.exit(1);
  }
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const problemas = [];
  for (const b of baseline) {
    const c = results.find((r) => r.id === b.id);
    if (!c) {
      problemas.push(`[${b.id}] no se ejecutó`);
      continue;
    }
    if (c.statusCode !== b.statusCode) problemas.push(`[${b.id}] status base=${b.statusCode} actual=${c.statusCode}`);
    if (c.message !== b.message) problemas.push(`[${b.id}] mensaje base=${JSON.stringify(b.message)} actual=${JSON.stringify(c.message)}`);
    for (const d of diff(c.schema, b.schema)) problemas.push(`[${b.id}] ${d}`);
  }
  if (problemas.length) {
    console.error('\n❌ COMPARACIÓN FALLIDA:\n' + problemas.map((p) => ' - ' + p).join('\n'));
    process.exit(1);
  }
  console.log('\n🎉 COMPARACIÓN EXITOSA: 0 diferencias');
}

run().catch((e) => {
  console.error('Error fatal:', e);
  process.exit(1);
});