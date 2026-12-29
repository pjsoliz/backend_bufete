/**
 * scripts/crud-check-avisos.js
 * Avisos de vencimiento por correo (Fase 12, paso 5). Usa el servicio compilado con fechas simuladas y un buzón falso.
 * Uso: npm run build && CORREO=1 bash scripts/pruebas-aisladas.sh 9 avisos
 */
require('reflect-metadata');
const http = require('http');
const { DataSource } = require('typeorm');
const { ok, request, ejecutar } = require('./lib/comun');
const { CorreoService } = require('../dist/modules/correo/correo.service');
const { AvisosVencimientoService, hitoDe } = require('../dist/modules/suscripciones/avisos-vencimiento.service');

const buzon = [];
let rechazar = '';
const servidor = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const m = JSON.parse(raw);
    const mal = m.to[0].email === rechazar;
    if (!mal) buzon.push(m);
    res.writeHead(mal ? 500 : 201).end('{}');
  });
});
const entorno = { ...process.env, CONTACTO_SUSCRIPCIONES: 'WhatsApp ficticio' };
const config = { get: (k) => entorno[k] };

ejecutar(async (admin, creados) => {
  if (!process.env.BREVO_URL || !/prueba/.test(process.env.DB_DATABASE || '')) throw new Error('Solo con CORREO=1 bash scripts/pruebas-aisladas.sh');
  await new Promise((r) => servidor.listen(Number(new URL(process.env.BREVO_URL).port), r));
  require('dotenv').config({ quiet: true });
  const db = await new DataSource({
    type: 'postgres', host: process.env.DB_HOST, port: Number(process.env.DB_PORT), username: process.env.DB_USERNAME, password: process.env.DB_PASSWORD, database: process.env.DB_DATABASE,
  }).initialize();
  const avisos = new AvisosVencimientoService(config, new CorreoService(config), db);
  try {
    console.log('--- qué aviso toca ---');
    const casos = { 8: null, 7: '7', 4: '7', 3: '3', 2: '3', 1: '1', 0: '1', '-1': 'vencida', '-7': 'vencida', '-8': 'lectura', '-14': 'lectura', '-15': null };
    for (const [d, h] of Object.entries(casos)) ok(hitoDe(Number(d)) === h, `a ${d} días: ${h}`);

    const [plan] = await db.query('SELECT id FROM planes WHERE activo LIMIT 1');
    const nueva = async (n) => {
      const email = `zz.aviso.${n}.${Date.now()}@example.com`;
      const r = await request('POST', '/usuarios', { nombreCompleto: `ZZ-CHECK aviso ${n}`, email }, admin);
      creados.usuarios.push(r.data.id);
      await request('PUT', `/suscripciones/${r.data.id}`, { planId: plan.id, enPrueba: n === 'b', venceEl: '2030-05-20' }, admin);
      return { id: r.data.id, email };
    };
    const a = await nueva('a');
    const b = await nueva('b');
    const de = (c) => buzon.filter((m) => m.to[0].email === c.email);

    console.log('\n--- una vez cada aviso ---');
    ok((await avisos.revisar('2030-05-12')) === 0, 'a 8 días todavía no');
    ok((await avisos.revisar('2030-05-13')) === 2 && /vence en 7 días/.test(de(a)[0].subject), `a 7 días, a las dos cuentas (${de(a)[0]?.subject})`);
    ok(/periodo de prueba/.test(de(b)[0].subject) && /plan /.test(de(a)[0].textContent) && de(a)[0].textContent.includes('20/05/2030'), 'distingue prueba y plan, y dice la fecha');
    ok(de(a)[0].textContent.includes('WhatsApp ficticio'), 'dice cómo renovar');
    ok((await avisos.revisar('2030-05-13')) === 0 && (await avisos.revisar('2030-05-14')) === 0, 'no lo repite');
    const simultaneos = await Promise.all([avisos.revisar('2030-05-17'), avisos.revisar('2030-05-17')]);
    ok(simultaneos[0] + simultaneos[1] === 2 && de(a).length === 2, 'dos procesos a la vez mandan uno solo');
    ok((await avisos.revisar('2030-05-20')) === 2 && /vence hoy/.test(de(a)[2].subject), 'el último día');

    console.log('\n--- vencida y solo lectura ---');
    await avisos.revisar('2030-05-21');
    ok(/venció/.test(de(a)[3].subject) && de(a)[3].textContent.includes('28/05/2030'), 'al vencer dice cuándo pasa a solo lectura');
    await avisos.revisar('2030-05-28');
    ok(/solo lectura/.test(de(a)[4].subject), 'y avisa al pasar');
    ok((await avisos.revisar('2030-06-10')) === 0, 'después no insiste');

    console.log('\n--- renovar, suspender y fallos ---');
    await request('PUT', `/suscripciones/${a.id}`, { planId: plan.id, enPrueba: false, venceEl: '2030-07-20' }, admin);
    await request('PUT', `/suscripciones/${b.id}`, { planId: plan.id, enPrueba: false, venceEl: '2030-07-20' }, admin);
    await request('PUT', `/usuarios/${b.id}`, { activo: false }, admin);
    const antes = de(b).length;
    rechazar = a.email;
    ok((await avisos.revisar('2030-07-13')) === 0 && de(b).length === antes, 'una cuenta suspendida no recibe avisos');
    rechazar = '';
    ok((await avisos.revisar('2030-07-13')) === 1, 'si el correo falla se reintenta, y al renovar empieza otra serie');
  } finally {
    await db.destroy();
    servidor.close();
    servidor.closeAllConnections();
  }
});
