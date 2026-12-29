/**
 * scripts/crud-check-paralelo.js
 * Trabajo de IA en paralelo (proveedor falso, escenario `lento`): varias conversaciones de un abogado avanzan a la vez, el
 * servidor no pasa de IA_TAREAS_SIMULTANEAS y otro abogado no espera a que termine quien pidió muchas (reparto justo).
 * `lento` no responde hasta agotar el tiempo: conviene acortarlo.
 * Uso: IA_TIEMPO_MAX_MS=2500 IA_REINTENTOS=0 bash scripts/pruebas-aisladas.sh 1 paralelo
 */
const { execFileSync } = require('child_process');
const { request, ok, crearAbogado, ejecutar } = require('./lib/comun');

const BASE = process.env.API_BASE_URL || 'http://localhost:3000/api';
const CUPOS = Number(process.env.IA_TAREAS_SIMULTANEAS) || 4;
const sql = (q) =>
  execFileSync('docker', ['exec', 'bufete-postgres', 'psql', '-U', 'postgres', '-d', process.env.DB_DATABASE || 'bufete_genesis', '-AtF', '|', '-c', q], {
    encoding: 'utf8',
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
  }).split('\n').filter(Boolean).map((l) => l.split('|'));

ejecutar(async (admin, creados) => {
  const a = await crearAbogado(admin, 'a', creados);
  const b = await crearAbogado(admin, 'b', creados);
  const preguntar = async (quien) => {
    const c = (await request('POST', '/agente/conversaciones', {}, quien.token)).data;
    const r = await fetch(`${BASE}/agente/conversaciones/${c.id}/mensajes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${quien.token}`, 'x-ia-escenario': 'lento' },
      body: JSON.stringify({ texto: '¿Qué es la asistencia familiar?' }),
    });
    return { id: c.id, status: r.status };
  };
  // Más de dos tandas: las tareas de una tanda acaban juntas, y al entrar B tiene que quedar alguna de A en cola. Sin reparto
  // justo, B entraría en la última, sin nada de A esperando.
  const deA = await Promise.all(Array.from({ length: CUPOS * 2 + 2 }, () => preguntar(a)));
  ok(deA.every((x) => x.status === 202), `A lanza ${deA.length} conversaciones seguidas sin esperar (${deA.map((x) => x.status)})`);
  const deB = await preguntar(b);
  ok(deB.status === 202, 'B lanza la suya después');

  let maximo = 0;
  let vistasEnLista = 0;
  let bEmpezoConAEsperando = false;
  const limite = Date.now() + 50000;
  while (Date.now() < limite) {
    const filas = sql(`SELECT estado, creado_por_usuario_id FROM ia_tareas WHERE creado_por_usuario_id IN ('${a.usuarioId}', '${b.usuarioId}')`);
    const procesando = filas.filter((f) => f[0] === 'procesando');
    maximo = Math.max(maximo, procesando.length);
    const bAvanza = filas.some((f) => f[1] === b.usuarioId && f[0] !== 'en_cola');
    if (bAvanza && filas.some((f) => f[1] === a.usuarioId && f[0] === 'en_cola')) bEmpezoConAEsperando = true;
    const lista = (await request('GET', '/agente/conversaciones', null, a.token)).data;
    vistasEnLista = Math.max(vistasEnLista, lista.filter((c) => c.procesando).length);
    if (!filas.some((f) => f[0] === 'en_cola' || f[0] === 'procesando')) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  ok(maximo === CUPOS, `se atienden ${CUPOS} a la vez, ni más ni menos (máximo visto: ${maximo})`);
  ok(vistasEnLista > 1, `la lista marca varias conversaciones trabajando (${vistasEnLista})`);
  ok(bEmpezoConAEsperando, 'B empieza aunque A siga teniendo tareas en cola');
  const pendientes = sql(`SELECT count(*) FROM ia_mensajes m JOIN ia_conversaciones c ON c.id = m.conversacion_id WHERE c.creado_por_usuario_id IN ('${a.usuarioId}', '${b.usuarioId}') AND m.estado = 'procesando'`);
  ok(pendientes[0][0] === '0', 'todas las conversaciones terminan');
});
