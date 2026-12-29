/**
 * scripts/crud-check-legal.js
 * Términos y privacidad: lectura pública, borrador y aceptación (Fase 12, paso 5).
 * Uso: LEGAL=1 bash scripts/pruebas-aisladas.sh 9 legal   (textos en vigor)
 *      bash scripts/pruebas-aisladas.sh 9 legal           (borrador)
 */
const { execFileSync } = require('child_process');
const { request, ok, esperar, crearUsuarioAbogado, ejecutar } = require('./lib/comun');

const VIGENTE = process.env.LEGAL_VIGENTE_DESDE;
const sql = (q) => execFileSync('docker', ['exec', 'bufete-postgres', 'psql', '-U', 'postgres', '-d', process.env.DB_DATABASE, '-Atqc', q], { encoding: 'utf8' }).trim();

ejecutar(async (admin, creados) => {
  if (!/prueba/.test(process.env.DB_DATABASE || '')) throw new Error('Solo con bash scripts/pruebas-aisladas.sh');
  console.log(`--- lectura (${VIGENTE ? 'en vigor' : 'borrador'}) ---`);
  for (const n of ['terminos', 'privacidad']) {
    const r = await request('GET', `/legal/${n}`);
    const texto = JSON.stringify(r.data);
    ok(r.status === 200 && r.data.titulo && r.data.secciones.length > 8 && r.data.secciones.every((s) => s.titulo && s.bloques.length), `${n}: se lee sin cuenta (${r.data.secciones?.length} secciones)`);
    ok(!/\{\{|\*\*|"#/.test(texto), 'sin marcas sin sustituir');
    ok(r.data.vigenteDesde === (VIGENTE || null) && (!VIGENTE || !texto.includes('por completar')), 'fecha y datos del titular');
  }
  esperar(await request('GET', '/legal/../../.env'), 404, 'no se sale de la carpeta');
  esperar(await request('GET', '/legal/otro'), 400, 'documento desconocido');

  console.log('\n--- aceptación ---');
  const u = await crearUsuarioAbogado(admin, 'legal');
  creados.usuarios.push(u.usuarioId);
  esperar(await request('GET', '/legal/aceptacion'), 401, 'sin sesión');
  esperar(await request('GET', '/legal/aceptacion', null, admin), 403, 'al administrador no se le pide');
  let r = await request('GET', '/legal/aceptacion', null, u.token);
  ok(r.status === 200 && r.data.pendiente === !!VIGENTE, `pendiente: ${r.data.pendiente}`);
  esperar(await request('POST', '/legal/aceptacion', { huella: 'x' }, u.token), 400, 'huella mal formada');
  esperar(await request('POST', '/legal/aceptacion', { huella: 'a'.repeat(64) }, u.token), 409, 'otro texto');
  if (!VIGENTE) return;
  sql(`UPDATE suscripciones SET vence_el = '2020-01-01' WHERE usuario_id = '${u.usuarioId}'`);
  const { huella } = r.data;
  const dos = await Promise.all([1, 2].map(() => request('POST', '/legal/aceptacion', { huella }, u.token)));
  ok(dos.every((x) => x.status === 204), 'se acepta también en solo lectura, y dos veces no molesta');
  r = await request('GET', '/legal/aceptacion', null, u.token);
  ok(r.data.pendiente === false, 'ya no se pide');
  ok(sql(`SELECT count(*) FROM aceptaciones_legales WHERE usuario_id = '${u.usuarioId}' AND version = '${VIGENTE}' AND huella = '${huella}'`) === '1', 'queda la versión y la huella del texto');
  sql(`UPDATE aceptaciones_legales SET huella = repeat('b', 64) WHERE usuario_id = '${u.usuarioId}'`);
  ok((await request('GET', '/legal/aceptacion', null, u.token)).data.pendiente === true, 'si el texto cambia, se vuelve a pedir');
});
