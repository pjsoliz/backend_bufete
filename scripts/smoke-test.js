/**
 * scripts/smoke-test.js
 * Prueba de humo contra http://localhost:3000/api
 * Solo Node.js nativo (sin dependencias adicionales).
 * 
 * Uso:
 *   node scripts/smoke-test.js            -> Ejecuta tests y genera docs/smoke.baseline.json
 *   node scripts/smoke-test.js --compare  -> Ejecuta tests y compara contra docs/smoke.baseline.json
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000/api';
const BASELINE_PATH = path.join(__dirname, '..', 'docs', 'smoke.baseline.json');
const isCompareMode = process.argv.includes('--compare');

// UUID v4 valido inexistente en la BD (evita ambiguedad con all-zeros)
const FAKE_UUID = '11111111-1111-4111-8111-111111111111';

function request(method, endpoint, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(BASE_URL + endpoint);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: method,
      headers: {
        'Content-Type': 'application/json',
      },
    };

    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    const payload = body ? JSON.stringify(body) : null;
    if (payload) {
      options.headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        let parsed = null;
        try {
          parsed = data ? JSON.parse(data) : null;
        } catch {
          parsed = data;
        }
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          data: parsed,
        });
      });
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

function extractSchema(data) {
  if (data === null) return 'null';
  if (data === undefined) return 'undefined';
  if (Array.isArray(data)) {
    if (data.length === 0) return [];
    return [extractSchema(data[0])];
  }
  if (typeof data === 'object') {
    const sorted = {};
    const keys = Object.keys(data).sort();
    for (const key of keys) {
      sorted[key] = extractSchema(data[key]);
    }
    return sorted;
  }
  return typeof data;
}

function deepEqual(a, b, currentPath = '') {
  const diffs = [];
  if (typeof a !== typeof b) {
    diffs.push(`Tipo diferente en ${currentPath || 'root'}: esperado ${typeof b}, actual ${typeof a}`);
    return diffs;
  }
  if (a === null || b === null || typeof a !== 'object') {
    if (a !== b) {
      diffs.push(`Valor diferente en ${currentPath || 'root'}: esperado ${JSON.stringify(b)}, actual ${JSON.stringify(a)}`);
    }
    return diffs;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    diffs.push(`Estructura array/objeto diferente en ${currentPath || 'root'}`);
    return diffs;
  }
  if (Array.isArray(a)) {
    if (a.length === 0 && b.length === 0) return diffs;
    if (a.length === 0 || b.length === 0) {
      diffs.push(`Array vacío vs con elementos en ${currentPath || 'root'}`);
      return diffs;
    }
    return deepEqual(a[0], b[0], `${currentPath}[0]`);
  }

  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();

  for (const k of keysB) {
    if (!(k in a)) {
      diffs.push(`Falta campo esperado "${k}" en ${currentPath || 'root'}`);
    }
  }
  for (const k of keysA) {
    if (!(k in b)) {
      diffs.push(`Campo adicional "${k}" en ${currentPath || 'root'}`);
    }
  }
  for (const k of keysB) {
    if (k in a) {
      const subDiffs = deepEqual(a[k], b[k], currentPath ? `${currentPath}.${k}` : k);
      diffs.push(...subDiffs);
    }
  }
  return diffs;
}

async function run() {
  console.log('='.repeat(60));
  console.log(`🔎 INICIANDO SMOKE TEST contra ${BASE_URL}`);
  console.log(`Modo: ${isCompareMode ? 'COMPARE (--compare)' : 'GENERAR BASELINE'}`);
  console.log('='.repeat(60));

  const results = [];
  let hasFailures = false;

  async function testCase(id, method, endpoint, body = null, token = null, expectedStatus = 200) {
    process.stdout.write(`Prueba [${id}] ${method} ${endpoint} ... `);
    try {
      const res = await request(method, endpoint, body, token);
      const isStatusOk = res.statusCode === expectedStatus;
      if (isStatusOk) {
        console.log(`OK (${res.statusCode})`);
      } else {
        console.log(`FALLO: obtenido ${res.statusCode}, esperado ${expectedStatus}`);
        hasFailures = true;
      }

      const entry = {
        id,
        method,
        endpoint,
        statusCode: res.statusCode,
        statusOk: isStatusOk,
        schema: extractSchema(res.data),
      };
      // Guardar message del error para diagnostico
      if (!isStatusOk && res.data && typeof res.data === 'object' && res.data.message) {
        entry.errorMessage = Array.isArray(res.data.message)
          ? res.data.message.join('; ')
          : String(res.data.message);
      }
      results.push(entry);

      return res;
    } catch (err) {
      console.log(`ERROR DE RED: ${err.message}`);
      hasFailures = true;
      results.push({
        id,
        method,
        endpoint,
        error: err.message,
        statusOk: false,
      });
      return null;
    }
  }

  // 1. Login con usuario admin
  const loginRes = await testCase(
    'auth_login_admin',
    'POST',
    '/auth/login',
    { email: 'admin@bufete.com', password: 'admin123' },
    null,
    200
  );

  let token = null;
  if (loginRes && loginRes.statusCode === 200 && loginRes.data?.access_token) {
    token = loginRes.data.access_token;
    console.log('🔑 Token JWT obtenido exitosamente.');

    // 2. Endpoints GET que consume el frontend (con token)
    await testCase('auth_profile', 'GET', '/auth/profile', null, token, 200);
    await testCase('usuarios_get_all', 'GET', '/usuarios', null, token, 200);
    await testCase('clientes_get_all', 'GET', '/clientes', null, token, 200);
    await testCase('abogados_get_all', 'GET', '/abogados', null, token, 200);
    await testCase('oficinas_get_all', 'GET', '/oficinas', null, token, 200);
    await testCase('areas_derecho_get_all', 'GET', '/areas-derecho', null, token, 200);
    await testCase('tipos_caso_get_all', 'GET', '/tipos-caso', null, token, 200);
    await testCase('citas_get_all_sin_filtros', 'GET', '/citas', null, token, 200);
    await testCase('citas_get_filtrado_estado', 'GET', '/citas?estado=pendiente', null, token, 200);
    await testCase('citas_get_filtrado_fechas', 'GET', '/citas?fechaInicio=2026-01-01&fechaFin=2026-12-31', null, token, 200);
    await testCase('reportes_casos_mas_solicitados', 'GET', '/reportes/casos-mas-solicitados', null, token, 200);
    await testCase('reportes_abogados_mas_solicitados', 'GET', '/reportes/abogados-mas-solicitados', null, token, 200);
    await testCase('reportes_estadisticas_mes', 'GET', '/reportes/estadisticas-mes?mes=5&anio=2026', null, token, 200);
    await testCase('reportes_areas_mas_solicitadas', 'GET', '/reportes/areas-mas-solicitadas', null, token, 200);
  } else {
    console.warn('\n AVISO: Login fallo (codigo ' + (loginRes ? loginRes.statusCode : 'N/A') + ').');
    console.warn('Se omiten endpoints que requieren token y se continua con pruebas de error y publicas.');
    hasFailures = true;
  }

  // 2.b Solo lectura logica citas (no escriben en la BD)
  await testCase(
    'citas_agente_disponibilidad',
    'POST',
    '/citas/agente/disponibilidad',
    { especialidad: 'Derecho Civil', urgencia: 'media' },
    null,
    200
  );

  await testCase(
    'citas_agente_disponibilidad_real',
    'POST',
    '/citas/agente/disponibilidad-real',
    { abogado_nombre: 'Carlos Mendoza', fecha: '2026-05-18' },
    null,
    200
  );

  // 3. Pruebas de errores esperados (sin crear ni modificar datos)
  await testCase(
    'error_login_password_incorrecta',
    'POST',
    '/auth/login',
    { email: 'admin@bufete.com', password: 'password_erronea_123' },
    null,
    401
  );

  await testCase(
    'error_ruta_protegida_sin_token',
    'GET',
    '/usuarios',
    null,
    null,
    401
  );

  await testCase(
    'error_login_body_invalido',
    'POST',
    '/auth/login',
    { email: 'no_es_un_email', password: '123' },
    null,
    400
  );

  await testCase(
    'error_cita_fecha_pasada',
    'POST',
    '/citas',
    {
      clienteId: FAKE_UUID,
      abogadoId: FAKE_UUID,
      areaDerechoId: FAKE_UUID,
      tipoCasoId: FAKE_UUID,
      fecha: '2020-01-01',
      hora: '10:00'
    },
    token,
    400
  );

  await testCase(
    'error_cita_mas_60_dias',
    'POST',
    '/citas',
    {
      clienteId: FAKE_UUID,
      abogadoId: FAKE_UUID,
      areaDerechoId: FAKE_UUID,
      tipoCasoId: FAKE_UUID,
      fecha: '2029-01-01',
      hora: '10:00'
    },
    token,
    400
  );

  console.log('='.repeat(60));
  const failedCases = results.filter((r) => !r.statusOk || r.error);
  console.log(`Pruebas ejecutadas: ${results.length} | Fallidas: ${failedCases.length}`);

  if (isCompareMode) {
    if (!fs.existsSync(BASELINE_PATH)) {
      console.error(`❌ ERROR: No se encontró el archivo baseline en ${BASELINE_PATH}`);
      process.exit(1);
    }

    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    console.log(`Comparando resultados actuales con baseline (${baseline.length} endpoints)...`);

    let totalDiffs = 0;

    for (const baseItem of baseline) {
      const current = results.find((r) => r.id === baseItem.id);
      if (!current) {
        console.error(`❌ Faltó la prueba "${baseItem.id}" en la ejecución actual.`);
        totalDiffs++;
        continue;
      }

      if (current.statusCode !== baseItem.statusCode) {
        console.error(`❌ Status code diferente en [${baseItem.id}]: baseline=${baseItem.statusCode}, actual=${current.statusCode}`);
        totalDiffs++;
      }

      const schemaDiffs = deepEqual(current.schema, baseItem.schema);
      if (schemaDiffs.length > 0) {
        console.error(`❌ Diferencias de estructura en [${baseItem.id}]:`);
        schemaDiffs.forEach((d) => console.error(`   - ${d}`));
        totalDiffs += schemaDiffs.length;
      }
    }

    if (totalDiffs > 0) {
      console.error(`\n❌ COMPARACIÓN FALLIDA: Se detectaron ${totalDiffs} diferencias contra el baseline.`);
      process.exit(1);
    } else {
      console.log('\n🎉 COMPARACIÓN EXITOSA: 0 diferencias detectadas contra smoke.baseline.json');
      process.exit(0);
    }
  } else {
    // Modo Generar Baseline: solo guardar si todos los casos pasaron
    if (hasFailures) {
      console.error('\nERROR: No se guarda el baseline porque hay casos fallidos:');
      failedCases.forEach((r) => {
        const detail = r.error || r.errorMessage || `statusCode=${r.statusCode}`;
        console.error(`   - [${r.id}] ${detail}`);
      });
      process.exit(1);
    }
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(results, null, 2), 'utf8');
    console.log(`Baseline guardado: ${BASELINE_PATH}`);
    console.log(`Todos los ${results.length} casos en statusOk=true.`);
  }
}

run().catch((err) => {
  console.error('Fatal error in smoke test:', err);
  process.exit(1);
});
