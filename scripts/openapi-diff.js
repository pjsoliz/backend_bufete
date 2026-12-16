/**
 * scripts/openapi-diff.js
 * Compara dos archivos OpenAPI: rutas, parámetros, cuerpo y códigos de respuesta.
 * Uso: node scripts/openapi-diff.js docs\openapi.baseline.json docs\openapi.nuevo.json
 */
const fs = require('fs');

const [, , archivoBase, archivoNuevo] = process.argv;
if (!archivoBase || !archivoNuevo) {
  console.error('Uso: node scripts/openapi-diff.js base.json nuevo.json');
  process.exit(1);
}

const cargar = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));

function operaciones(doc) {
  const mapa = new Map();
  for (const [ruta, metodos] of Object.entries(doc.paths || {})) {
    for (const [metodo, op] of Object.entries(metodos)) {
      mapa.set(`${metodo.toUpperCase()} ${ruta}`, {
        cuerpo: op.requestBody ? 'sí' : 'no',
        parametros: (op.parameters || []).map((p) => `${p.in}:${p.name}`).sort().join(', ') || '-',
        respuestas: Object.keys(op.responses || {}).sort().join(', '),
      });
    }
  }
  return mapa;
}

const base = operaciones(cargar(archivoBase));
const nuevo = operaciones(cargar(archivoNuevo));
let hallazgos = 0;
const avisar = (texto) => {
  hallazgos++;
  console.log(texto);
};

for (const clave of base.keys()) if (!nuevo.has(clave)) avisar(`❌ Falta en la versión nueva: ${clave}`);
for (const clave of nuevo.keys()) if (!base.has(clave)) avisar(`➕ Ruta nueva: ${clave}`);
for (const [clave, antes] of base) {
  const despues = nuevo.get(clave);
  if (!despues) continue;
  for (const campo of ['cuerpo', 'parametros', 'respuestas']) {
    if (antes[campo] !== despues[campo]) {
      avisar(`⚠️  ${clave} -> ${campo}: antes "${antes[campo]}", ahora "${despues[campo]}"`);
    }
  }
}

console.log(`\nRutas: ${base.size} antes, ${nuevo.size} ahora.`);
console.log(hallazgos ? `${hallazgos} diferencias (revísalas arriba).` : '🎉 Sin diferencias de rutas, parámetros, cuerpo ni respuestas.');