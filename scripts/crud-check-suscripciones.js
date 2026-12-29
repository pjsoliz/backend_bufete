/**
 * scripts/crud-check-suscripciones.js
 * Planes, suscripciones, pagos y cupo mensual de IA (Fase 12, paso 2):
 * - solo el admin; un abogado recibe 403 y sin token 401;
 * - la cuenta nueva nace con 14 días de prueba en el plan activo más barato;
 * - un pago extiende desde el final de lo vigente (o desde hoy si venció); anularlo deja todo como estaba;
 * - vencida o sin cupo -> la IA falla con `suscripcion_vencida` / `cupo_mensual` sin gastar, y el resto sigue abierto.
 * Requisitos: migración 021, IA_PROVEEDOR=falso y `docker exec ... psql`. Uso: node scripts/crud-check-suscripciones.js
 */
const { execFileSync } = require('child_process');
const { request, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const ID_FALSO = '00000000-0000-4000-8000-000000000000';
const sql = (consulta) =>
  execFileSync('docker', ['exec', process.env.PG_CONTENEDOR || 'bufete-postgres', 'psql', '-U', process.env.DB_USERNAME || 'postgres',
    '-d', process.env.DB_DATABASE || 'bufete_genesis', '-At', '-c', consulta], { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } }).trim();
const hoy = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
const mas = (fecha, dias) => new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 864e5).toISOString().slice(0, 10);
/** Último día cubierto por `meses` que empiezan en `desde`, recortando a fin de mes como PostgreSQL. */
function hasta(desde, meses) {
  const [a, m, d] = desde.split('-').map(Number);
  const finDeMes = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();
  return mas(new Date(Date.UTC(a, m - 1 + meses, Math.min(d, finDeMes))).toISOString().slice(0, 10), -1);
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function preguntar(token) {
  const conv = (await request('POST', '/agente/conversaciones', {}, token)).data;
  const envio = await request('POST', `/agente/conversaciones/${conv.id}/mensajes`, { texto: '¿Qué requisitos tiene el divorcio?' }, token);
  const id = envio.data && envio.data.respuesta && envio.data.respuesta.id;
  for (let i = 0; i < 60; i++) {
    const m = (await request('GET', `/agente/conversaciones/${conv.id}/mensajes/${id}`, null, token)).data;
    if (m && m.estado && m.estado !== 'procesando') return m;
    await dormir(500);
  }
  return null;
}

ejecutar(async (admin, creados) => {
  const marca = Date.now();
  const planesAntes = (await request('GET', '/planes', null, admin)).data;
  const a = await crearAbogado(admin, 'a', creados);
  const suya = async () => (await request('GET', '/suscripciones', null, admin)).data.cuentas.find((c) => c.usuarioId === a.usuarioId);
  const pago = (cuerpo, id = a.usuarioId, token = admin) => request('POST', `/suscripciones/${id}/pagos`, cuerpo, token);
  try {
    console.log('--- acceso ---');
    for (const [m, r] of [['GET', '/planes'], ['POST', '/planes'], ['GET', '/suscripciones'], ['PUT', `/suscripciones/${a.usuarioId}`], ['GET', `/suscripciones/${a.usuarioId}/pagos`], ['POST', `/suscripciones/${a.usuarioId}/pagos`]]) {
      esperar(await request(m, r, null, a.token), 403, `abogado ${m} ${r.replace(a.usuarioId, ':id')}`);
    }
    esperar(await request('GET', '/suscripciones'), 401, 'sin token');

    console.log('\n--- planes ---');
    let r = await request('POST', '/planes', { nombre: `ZZ-CHECK A ${marca}`, precioMensual: 120.5, tokensMes: 500000 }, admin);
    esperar(r, 201, 'crear plan');
    const planA = r.data;
    ok(planA.precioMensual === 120.5 && planA.tokensMes === 500000 && planA.activo && planA.cuentas === 0, `números y no textos (${JSON.stringify(planA)})`);
    esperar(await request('POST', '/planes', { nombre: `zz-check a ${marca}`, precioMensual: 1, tokensMes: 1 }, admin), 409, 'nombre repetido');
    for (const [mal, texto] of [[{ precioMensual: -1 }, 'precio negativo'], [{ tokensMes: 1.5 }, 'cupo con decimales'], [{ nombre: '   ' }, 'nombre en blanco'], [{ otro: 1 }, 'campo extra']]) {
      esperar(await request('POST', '/planes', { nombre: 'ZZ-CHECK mal', precioMensual: 1, tokensMes: 1, ...mal }, admin), 400, texto);
    }
    const planB = (await request('POST', '/planes', { nombre: `ZZ-CHECK B ${marca}`, precioMensual: 300, tokensMes: 0 }, admin)).data;
    r = await request('PUT', `/planes/${planB.id}`, { activo: false }, admin);
    ok(r.status === 200 && r.data.activo === false && r.data.precioMensual === 300, 'desactivar no toca lo demás');
    esperar(await request('PUT', `/planes/${ID_FALSO}`, { precioMensual: 1 }, admin), 404, 'plan inexistente');

    console.log('\n--- prueba al crear la cuenta ---');
    let s = await suya();
    const barato = planesAntes.filter((p) => p.activo).sort((x, y) => x.precioMensual - y.precioMensual)[0];
    ok(s.enPrueba && s.estado === 'en_prueba' && s.diasRestantes === 14 && s.venceEl === mas(hoy, 14) && s.plan.id === barato.id, `14 días en el plan más barato (${s.venceEl}, ${s.plan && s.plan.nombre})`);
    ok((await preguntar(a.token)).estado === 'listo', 'en prueba, la IA responde');
    s = await suya();
    ok(s.tokensUsados > 0, `su consumo del mes se ve (${s.tokensUsados})`);

    console.log('\n--- pagos ---');
    const base = { planId: planA.id, meses: 1, monto: 120.5, metodo: 'qr' };
    for (const [mal, texto] of [[{ meses: 0 }, '0 meses'], [{ meses: 25 }, '25 meses'], [{ monto: -5 }, 'monto negativo'], [{ monto: 1.234 }, 'tres decimales'], [{ metodo: 'cheque' }, 'forma de pago desconocida'], [{ pagadoEl: mas(hoy, 1) }, 'fecha futura'], [{ pagadoEl: '2026-02-31' }, 'fecha que no existe'], [{ planId: planB.id }, 'plan inactivo'], [{ planId: ID_FALSO }, 'plan inexistente']]) {
      esperar(await pago({ ...base, ...mal }), 400, texto);
    }
    esperar(await pago(base, ID_FALSO), 404, 'cuenta inexistente');
    const idAdmin = sql("SELECT id FROM usuarios WHERE rol = 'admin' LIMIT 1");
    esperar(await pago(base, idAdmin), 404, 'el admin no tiene suscripción');
    const ingresosAntes = (await request('GET', '/suscripciones', null, admin)).data.resumen;
    r = await pago({ ...base, referencia: 'QR 001' });
    esperar(r, 201, 'registrar un mes');
    const fin1 = hasta(mas(hoy, 15), 1);
    ok(r.data.venceEl === fin1 && !r.data.enPrueba && r.data.estado === 'al_dia' && r.data.plan.id === planA.id, `empieza al acabar la prueba: hasta ${fin1} (${r.data.venceEl})`);
    r = (await request('GET', '/suscripciones', null, admin)).data;
    ok(Math.abs(r.resumen.ingresosMes - ingresosAntes.ingresosMes - 120.5) < 0.001 && Math.abs(r.resumen.ingresoMensualPrevisto - ingresosAntes.ingresoMensualPrevisto - 120.5) < 0.001, 'suma a los ingresos del mes y a los previstos');
    ok(r.ingresosPorMes.length === 12 && r.ingresosPorMes[11].mes === hoy.slice(0, 7), 'doce meses de ingresos');
    const [p1, p2] = await Promise.all([pago({ ...base, meses: 2, monto: 241 }), pago({ ...base, meses: 2, monto: 241 })]);
    const fin3 = hasta(mas(hasta(mas(fin1, 1), 2), 1), 2);
    ok(p1.status === 201 && p2.status === 201 && (await suya()).venceEl === fin3, `dos pagos a la vez suman los dos (${fin3})`);
    let lista = (await request('GET', `/suscripciones/${a.usuarioId}/pagos`, null, admin)).data;
    ok(lista.length === 3 && lista[0].anulable && !lista[1].anulable && !lista[2].anulable && lista[2].referencia === 'QR 001', 'historial: solo el último se puede anular');

    console.log('\n--- anular ---');
    esperar(await request('POST', `/suscripciones/pagos/${lista[2].id}/anular`, { motivo: 'error' }, admin), 409, 'uno que no es el último');
    esperar(await request('POST', `/suscripciones/pagos/${lista[0].id}/anular`, {}, admin), 400, 'sin motivo');
    esperar(await request('POST', `/suscripciones/pagos/${ID_FALSO}/anular`, { motivo: 'error' }, admin), 404, 'pago inexistente');
    for (const i of [0, 1, 2]) esperar(await request('POST', `/suscripciones/pagos/${lista[i].id}/anular`, { motivo: 'se registró por error' }, admin), 200, `anular ${i + 1} de 3`);
    s = await suya();
    ok(s.enPrueba && s.venceEl === mas(hoy, 14) && s.plan.id === barato.id, 'vuelve a la prueba original');
    esperar(await request('POST', `/suscripciones/pagos/${lista[0].id}/anular`, { motivo: 'otra vez' }, admin), 409, 'anular dos veces');
    lista = (await request('GET', `/suscripciones/${a.usuarioId}/pagos`, null, admin)).data;
    ok(lista.length === 3 && lista.every((p) => p.anulado && p.anuladoMotivo) && (await request('GET', '/suscripciones', null, admin)).data.resumen.ingresosMes === ingresosAntes.ingresosMes, 'quedan en el historial y no cuentan como ingreso');

    console.log('\n--- ajuste a mano y vencimiento ---');
    const ajustar = (cuerpo) => request('PUT', `/suscripciones/${a.usuarioId}`, { planId: planA.id, enPrueba: false, venceEl: hoy, ...cuerpo }, admin);
    esperar(await ajustar({ venceEl: '2027-02-30' }), 400, 'fecha que no existe');
    esperar(await ajustar({ venceEl: '2999-01-01' }), 400, 'año disparatado');
    r = await ajustar({});
    ok(r.data.diasRestantes === 0 && r.data.estado === 'por_vencer', 'vence hoy: todavía vale');
    ok((await preguntar(a.token)).estado === 'listo', 'el último día la IA responde');
    r = await ajustar({ venceEl: mas(hoy, -1) });
    ok(r.data.estado === 'vencida', 'ayer: vencida');
    const gasto = async () => (await suya()).tokensUsados;
    let antes = await gasto();
    let m = await preguntar(a.token);
    ok(m.errorCodigo === 'suscripcion_vencida' && (await gasto()) === antes, `vencida: la IA no responde ni gasta (${m.errorCodigo})`);
    esperar(await request('GET', '/clientes', null, a.token), 200, 'vencida: sus datos siguen abiertos');
    r = await pago(base);
    ok(r.data.venceEl === hasta(hoy, 1), `pagar tras vencer cuenta desde hoy (${r.data.venceEl})`);
    const [ultimo] = (await request('GET', `/suscripciones/${a.usuarioId}/pagos`, null, admin)).data;
    await ajustar({ venceEl: mas(hoy, 60) });
    esperar(await request('POST', `/suscripciones/pagos/${ultimo.id}/anular`, { motivo: 'error' }, admin), 409, 'anular tras un ajuste a mano');

    console.log('\n--- cupo mensual ---');
    await request('PUT', `/planes/${planA.id}`, { tokensMes: 0 }, admin);
    antes = await gasto();
    m = await preguntar(a.token);
    ok(m.errorCodigo === 'cupo_mensual' && (await gasto()) === antes, `sin cupo: no se llama al proveedor (${m.errorCodigo})`);
    await request('PUT', `/planes/${planA.id}`, { tokensMes: 500000 }, admin);
    ok((await preguntar(a.token)).estado === 'listo', 'al ampliar el cupo vuelve a responder');
    sql(`DELETE FROM suscripciones WHERE usuario_id = '${a.usuarioId}'`);
    ok((await suya()).estado === 'sin_plan' && (await preguntar(a.token)).errorCodigo === 'suscripcion_vencida', 'sin suscripción tampoco hay IA');
    const texto = JSON.stringify((await request('GET', '/suscripciones', null, admin)).data);
    ok(!/caso|cliente|conversacion/i.test(texto.replace(/@[^"]+/g, '')), 'la respuesta no menciona nada de los expedientes');
  } finally {
    sql(`DELETE FROM pagos_suscripcion WHERE usuario_id = '${a.usuarioId}'`);
    sql(`DELETE FROM suscripciones WHERE usuario_id = '${a.usuarioId}'`);
    sql(`DELETE FROM planes WHERE nombre LIKE 'ZZ-CHECK % ${marca}'`);
  }
});
