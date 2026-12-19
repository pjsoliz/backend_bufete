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
const RAIZ = ['abogado', 'periodo', 'resumen', 'citasPorMes', 'casosPorEstado', 'casosPorTipo', 'proximasCitas', 'recomendaciones'];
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
  const tipoCaso = await primero('/tipos-caso', admin);
  const tipoCita = await primero('/tipos-cita', admin);
  const oficina = await primero('/oficinas', admin);

  let r = await request('POST', '/clientes', { nombreCompleto: 'ZZ-CHECK cliente desempeno' }, a.token);
  const clienteId = r.data && r.data.id;
  if (!clienteId) throw new Error(`No se pudo crear el cliente (${r.status})`);
  creados.clientes.push(clienteId);
  r = await request('POST', '/casos', { titulo: 'ZZ-CHECK caso desempeno', clienteId, tipoCasoId: tipoCaso.id }, a.token);
  esperar(r, 201, 'A crea un caso');
  r = await request(
    'POST',
    '/citas',
    {
      clienteId,
      areaDerechoId: tipoCaso.areaDerechoId,
      tipoCasoId: tipoCaso.id,
      tipoCitaId: tipoCita.id,
      oficinaId: oficina.id,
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
  ok(d && d.casosPorEstado.length >= 1 && d.casosPorTipo.some((t) => t.tipo === tipoCaso.nombre), 'casos por estado y por tipo');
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
});
