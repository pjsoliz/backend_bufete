/**
 * scripts/crud-check-desempeno.js
 * Verifica GET /reportes/mi-desempeno: alcance por abogado, parámetros del admin, forma de la respuesta.
 * Crea registros temporales "ZZ-CHECK ..." y los elimina al terminar.
 * Requiere catálogos cargados (scripts/seed-dev.js) y el backend corriendo.
 * Uso: node scripts/crud-check-desempeno.js
 */
const { request, ok, esperar, crearAbogado, ejecutar } = require('./lib/comun');

const RESUMEN = [
  'casosActivos', 'casosNuevosPeriodo', 'casosCerradosPeriodo', 'citasPeriodo', 'citasAtendidas',
  'citasCanceladas', 'tasaAsistencia', 'clientesActivos', 'clientesNuevosPeriodo',
  'documentosPendientesRevision', 'usoIa',
];
const RAIZ = ['abogado', 'periodo', 'resumen', 'citasPorMes', 'casosPorEstado', 'casosPorArea', 'proximasCitas', 'recomendaciones'];
const tiene = (obj, claves) => !!obj && claves.every((k) => k in obj);

function diaHabil() {
  // Hora de Bolivia (UTC-4), como el backend.
  const d = new Date(Date.now() - 4 * 60 * 60 * 1000 + 7 * 24 * 60 * 60 * 1000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().split('T')[0];
}

async function primero(ruta, token) {
  const r = await request('GET', ruta, null, token);
  if (!Array.isArray(r.data) || r.data.length === 0) throw new Error(`Sin datos en ${ruta}: ejecute el seed`);
  return r.data[0];
}

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const area = await primero('/areas-derecho', admin);
  const tipos = await request('GET', '/tipos-cita', null, admin);
  // Las de tipo «Audiencia» salen con tipo `audiencia`: aquí hace falta una cita normal.
  const tipoCita = (Array.isArray(tipos.data) ? tipos.data : []).find((t) => !/audiencia/i.test(t.nombre));
  if (!tipoCita) throw new Error('Sin tipos de cita: ejecute el seed');

  let r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK cliente desempeno' }, a.token);
  const clienteId = r.data && r.data.id;
  if (!clienteId) throw new Error(`No se pudo crear el cliente (${r.status})`);
  creados.clientes.push(clienteId);
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso desempeno', clienteId, areaDerechoId: area.id }, a.token);
  esperar(r, 201, 'A crea un caso');
  r = await request(
    'POST',
    '/citas',
    {
      clienteId,
      areaDerechoId: area.id,
      tipoCitaId: tipoCita.id,
      fecha: diaHabil(),
      hora: '09:00',
    },
    a.token,
  );
  esperar(r, 201, 'A agenda una cita');

  console.log('\n--- datos propios de A ---');
  r = await request('GET', '/reportes/mi-desempeno', null, a.token);
  esperar(r, 200, 'A pide su desempeño');
  const d = r.data;
  ok(tiene(d, RAIZ), 'la respuesta tiene todas las claves de primer nivel');
  ok(tiene(d && d.resumen, RESUMEN) && tiene(d.resumen.usoIa, ['analisis', 'borradores', 'revisiones']), 'el resumen tiene todas las claves');
  ok(d && tiene(d.abogado, ['id', 'nombreCompleto']) && d.abogado.id === a.id, 'el abogado de la respuesta es A');
  ok(d && tiene(d.periodo, ['desde', 'hasta', 'meses']) && d.periodo.meses === 6, 'periodo por defecto de 6 meses');
  ok(d && d.citasPorMes.length === 6, 'citasPorMes tiene 6 elementos');
  ok(d && d.citasPorMes.every((m, i, l) => /^\d{4}-\d{2}$/.test(m.mes) && (i === 0 || l[i - 1].mes < m.mes)), 'citasPorMes en orden ascendente');
  ok(d && d.resumen.casosActivos === 1 && d.resumen.casosNuevosPeriodo === 1, 'A cuenta su caso');
  ok(d && d.resumen.clientesActivos === 1 && d.resumen.clientesNuevosPeriodo === 1, 'A cuenta su cliente');
  ok(d && d.proximasCitas.length === 1 && tiene(d.proximasCitas[0], ['id', 'fecha', 'hora', 'cliente', 'tipoCita', 'casoCodigo']), 'A ve su próxima cita');
  ok(d && d.casosPorEstado.length >= 1 && d.casosPorArea.some((t) => t.area === area.nombre), 'casos por estado y por área de derecho');
  ok(d && d.recomendaciones.length >= 1 && d.recomendaciones.length <= 5 && d.recomendaciones.every((x) => tiene(x, ['nivel', 'titulo', 'detalle', 'enlace'])), 'recomendaciones con forma válida (máximo 5)');
  ok(d && !JSON.stringify(d.recomendaciones).includes('ZZ-CHECK'), 'las recomendaciones no llevan datos personales');
  r = await request('GET', '/reportes/mi-desempeno?meses=12', null, a.token);
  ok(r.status === 200 && r.data.citasPorMes.length === 12 && r.data.periodo.meses === 12, 'meses=12 da 12 elementos');
  r = await request('GET', '/reportes/mi-desempeno?meses=3', null, a.token);
  ok(r.status === 200 && r.data.citasPorMes.length === 3, 'meses=3 da 3 elementos');

  console.log('\n--- aislamiento ---');
  r = await request('GET', `/reportes/mi-desempeno?abogadoId=${a.id}`, null, b.token);
  ok(r.status === 200 && r.data.abogado.id === b.id, 'B ignora abogadoId y ve lo suyo');
  ok(r.data.resumen.casosActivos === 0 && r.data.resumen.clientesActivos === 0 && r.data.proximasCitas.length === 0 && r.data.citasPorMes.every((m) => m.total === 0), 'B no ve datos de A');
  esperar(await request('GET', '/reportes/mi-desempeno'), 401, 'sin token');

  console.log('\n--- admin ---');
  esperar(await request('GET', '/reportes/mi-desempeno', null, admin), 400, 'admin sin abogadoId');
  esperar(await request('GET', '/reportes/mi-desempeno?abogadoId=no-es-uuid', null, admin), 400, 'admin con abogadoId inválido');
  r = await request('GET', `/reportes/mi-desempeno?abogadoId=${a.id}`, null, admin);
  ok(r.status === 200 && r.data.abogado.id === a.id && r.data.resumen.casosActivos === 1, 'admin con abogadoId ve a A (200)');
  esperar(await request('GET', '/reportes/mi-desempeno?abogadoId=00000000-0000-4000-8000-000000000000', null, admin), 404, 'abogadoId inexistente');

  console.log('\n--- meses fuera de rango ---');
  for (const m of ['2', '13', '0', 'abc', '4.5']) {
    esperar(await request('GET', `/reportes/mi-desempeno?meses=${m}`, null, a.token), 400, `meses=${m}`);
  }

  console.log('\n--- plazos, próximos y métricas nuevas ---');
  const hoyBo = new Date(Date.now() - 4 * 60 * 60 * 1000);
  const dia = (n) => new Date(hoyBo.getTime() + n * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso vence pronto', clienteId, areaDerechoId: area.id, fechaProximoVencimiento: dia(5) }, a.token);
  esperar(r, 201, 'A crea un caso con vencimiento en 5 días');
  const casoPronto = r.data && r.data.id;
  ok(r.data && r.data.fechaProximoVencimiento === dia(5), 'el caso devuelve fechaProximoVencimiento');
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso vencido', clienteId, areaDerechoId: area.id, fechaProximoVencimiento: dia(-3) }, a.token);
  esperar(r, 201, 'A crea un caso con el plazo vencido');
  const casoVencido = r.data && r.data.id;
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso sin plazo', clienteId, areaDerechoId: area.id }, a.token);
  esperar(r, 201, 'A crea un caso sin plazo');

  r = await request('GET', '/casos?orden=vencimiento', null, a.token);
  const fechas = Array.isArray(r.data) ? r.data.map((c) => c.fechaProximoVencimiento) : [];
  ok(r.status === 200 && fechas.length === 4, `GET /casos?orden=vencimiento -> 200 con 4 casos (${fechas.length})`);
  ok(fechas[0] === dia(-3) && fechas[1] === dia(5) && fechas.slice(2).every((f) => f === null), `orden=vencimiento: vencimiento más próximo primero, sin plazo al final (${JSON.stringify(fechas)})`);
  esperar(await request('GET', '/casos?orden=otro', null, a.token), 400, 'orden desconocido');

  r = await request('GET', '/reportes/mi-desempeno', null, a.token);
  const n = r.data;
  ok(Array.isArray(n.proximos) && n.proximos.every((p) => tiene(p, ['tipo', 'fecha', 'hora', 'titulo', 'casoId', 'codigoCaso', 'citaId'])), 'proximos tiene la forma esperada');
  const plazo = n.proximos.find((p) => p.tipo === 'plazo' && p.casoId === casoPronto);
  ok(!!plazo && plazo.fecha === dia(5) && plazo.hora === null && plazo.citaId === null && !!plazo.codigoCaso, 'el plazo de 5 días aparece como tipo plazo');
  ok(!n.proximos.some((p) => p.tipo === 'plazo' && p.casoId === casoVencido), 'el plazo ya vencido no está en proximos');
  const cita = n.proximos.find((p) => p.tipo === 'cita' && p.citaId);
  ok(!!cita && /^\d{2}:\d{2}$/.test(cita.hora), 'la cita agendada aparece como tipo cita con su hora');
  ok(n.proximos.every((p, i, l) => i === 0 || `${l[i - 1].fecha} ${l[i - 1].hora || ''}` <= `${p.fecha} ${p.hora || ''}`), 'proximos está ordenado por fecha y hora');
  ok(n.proximos.every((p) => p.fecha >= dia(0) && p.fecha <= dia(15)), 'proximos cubre solo los próximos 15 días');
  ok(n.plazosVencidos === 1, `plazosVencidos cuenta el caso vencido (${n.plazosVencidos})`);
  ok(Array.isArray(n.casosSinMovimiento) && n.casosSinMovimiento.length === 0, 'casos recién creados no están sin movimiento');
  ok(Number.isInteger(n.citasSinResultado) && n.citasSinResultado === 0, 'citasSinResultado es un entero (0 aquí)');
  ok(Array.isArray(n.diasPromedioPorEtapa) && n.diasPromedioPorEtapa.every((e) => typeof e.etapa === 'string' && Number.isInteger(e.dias) && e.dias >= 0), 'diasPromedioPorEtapa tiene la forma esperada');
  ok(n.diasPromedioPorEtapa.some((e) => e.etapa === 'inicio'), 'diasPromedioPorEtapa incluye la etapa inicial');
  ok(n.resumen.casosCerradosPeriodo === 0, 'aún no hay casos cerrados');
  r = await request('PATCH', `/casos/${casoVencido}/estado`, { estado: 'cerrado' }, a.token);
  esperar(r, 200, 'A cierra el caso vencido');
  ok(r.data && r.data.fechaCierre === dia(0), `el cierre guarda fechaCierre de hoy (${r.data && r.data.fechaCierre})`);
  r = await request('GET', '/reportes/mi-desempeno', null, a.token);
  ok(r.data.resumen.casosCerradosPeriodo === 1, `cerrados se cuenta por fecha_cierre (${r.data.resumen.casosCerradosPeriodo})`);
  ok(r.data.plazosVencidos === 0, 'un caso cerrado deja de contar como plazo vencido');
  r = await request('PATCH', `/casos/${casoVencido}/estado`, { estado: 'en_evaluacion' }, a.token);
  ok(r.status === 200 && r.data.fechaCierre === null, 'al reabrir, fechaCierre vuelve a null');
});
