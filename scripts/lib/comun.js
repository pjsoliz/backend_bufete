/**
 * Utilidades compartidas por los crud-check de aislamiento: peticiones, comprobaciones
 * y dos abogados temporales (usuario + perfil vinculado).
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
    const headers = { 'Content-Type': 'application/json', Connection: 'close' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
    const req = http.request(
      { hostname: url.hostname, port: url.port, path: url.pathname + url.search, method, headers, agent: false },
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

/**
 * Petición multipart/form-data (subida de archivos) con fetch, FormData y Blob nativos.
 * archivo: { nombre, tipo, contenido (Buffer) } se envía en el campo `archivo`.
 */
async function subirArchivo(endpoint, archivo, campos, token) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos || {})) form.append(k, v);
  if (archivo) form.append('archivo', new Blob([archivo.contenido], { type: archivo.tipo }), archivo.nombre);
  const res = await fetch(BASE_URL + endpoint, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }
  return { status: res.status, data };
}

/** GET de un archivo binario: devuelve status, cabeceras y el contenido como Buffer. */
async function descargar(endpoint, token) {
  const res = await fetch(BASE_URL + endpoint, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) };
}

let fallos = 0;
function ok(condicion, mensaje) {
  console.log(`${condicion ? '✅' : '❌'} ${mensaje}`);
  if (!condicion) fallos++;
}

function esperar(r, status, mensaje) {
  ok(r.status === status, `${mensaje} -> ${status} (obtenido ${r.status})`);
}

const incluye = (r, id) => Array.isArray(r.data) && r.data.some((x) => x.id === id);

async function login(credenciales) {
  const r = await request('POST', '/auth/login', credenciales);
  return r.data && r.data.access_token;
}

/** Define la contraseña de una cuenta como lo haría su dueño: con el enlace de un solo uso que pide el admin. */
async function abrirCuenta(adminToken, usuarioId, password) {
  const enlace = await request('POST', `/usuarios/${usuarioId}/enlace-acceso`, null, adminToken);
  if (enlace.status !== 201) throw new Error(`No se pudo pedir el enlace de acceso (${enlace.status})`);
  const r = await request('POST', '/auth/definir-contrasena', { token: enlace.data.token, nueva: password });
  if (r.status !== 204) throw new Error(`No se pudo definir la contraseña (${r.status})`);
}

async function crearUsuarioAbogado(adminToken, etiqueta) {
  const email = `zz.check.${etiqueta}.${Date.now()}.${process.pid}@example.com`;
  const password = 'Check12345';
  const r = await request(
    'POST',
    '/usuarios',
    { nombreCompleto: `ZZ-CHECK usuario ${etiqueta}`, email, rol: 'abogado' },
    adminToken,
  );
  if (r.status !== 201) throw new Error(`No se pudo crear el usuario ${etiqueta} (${r.status})`);
  await abrirCuenta(adminToken, r.data.id, password);
  return { usuarioId: r.data.id, email, token: await login({ email, password }) };
}

/** Usuario abogado con su perfil vinculado. Se anota en `creados` para borrarlo al final. */
async function crearAbogado(adminToken, etiqueta, creados) {
  const usuario = await crearUsuarioAbogado(adminToken, etiqueta);
  creados.usuarios.push(usuario.usuarioId);
  const r = await request(
    'POST',
    '/abogados',
    { nombre: `ZZ-CHECK abogado ${etiqueta}`, email: usuario.email, usuarioId: usuario.usuarioId },
    adminToken,
  );
  if (r.status !== 201) throw new Error(`No se pudo crear el abogado ${etiqueta} (${r.status})`);
  creados.abogados.push(r.data.id);
  creados.tokens.push(usuario.token);
  return { ...usuario, id: r.data.id };
}

/** Borra un expediente con la cuenta de su dueño: el admin no puede. Para un ajeno la API responde 404 y se prueba el siguiente. */
async function borrarConDueno(creados, ruta) {
  for (const token of creados.tokens) if ((await request('DELETE', ruta, null, token)).status < 300) return true;
  return false;
}

/** El orden importa: borrar un cliente arrastra sus citas y casos, que impiden borrar al abogado. */
async function limpiar(adminToken, creados) {
  for (const id of creados.clientes) await borrarConDueno(creados, `/clientes/${id}?definitivo=true`);
  for (const id of creados.abogados) await request('DELETE', `/abogados/${id}`, null, adminToken);
  for (const id of creados.usuarios) await request('DELETE', `/usuarios/${id}`, null, adminToken);
}

/** Envuelve el script: inicia sesión como admin, limpia al terminar y fija el código de salida. */
async function ejecutar(prueba) {
  const admin = await login(ADMIN);
  if (!admin) {
    console.error('❌ No se pudo iniciar sesión como admin');
    process.exit(1);
  }
  const creados = { clientes: [], abogados: [], usuarios: [], tokens: [] };
  let salida = null;
  try {
    await prueba(admin, creados);
  } catch (e) {
    if (e && e.codigoSalida) {
      // Salida controlada (por ejemplo, falta configuración del servidor): se limpia y se sale con ese código.
      console.error(`❌ ${e.message}`);
      salida = e.codigoSalida;
    } else {
      console.error('Error fatal:', e.message);
      fallos++;
    }
  } finally {
    await limpiar(admin, creados);
  }
  if (salida) process.exit(salida);
  console.log(fallos ? `\n❌ ${fallos} comprobaciones fallaron` : '\n🎉 Todas las comprobaciones pasaron');
  process.exit(fallos ? 1 : 0);
}

module.exports = {
  request,
  subirArchivo,
  descargar,
  ok,
  esperar,
  incluye,
  abrirCuenta,
  borrarConDueno,
  crearAbogado,
  crearUsuarioAbogado,
  ejecutar,
};
