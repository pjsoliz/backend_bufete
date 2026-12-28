/**
 * Cuenta de abogado de demostración, SOLO para desarrollo local (se niega a correr contra otra dirección).
 *   node scripts/cuenta-demo.js            crea la cuenta (si ya existe, no la toca)
 *   node scripts/cuenta-demo.js --borrar   borra la cuenta y sus clientes, casos y citas
 * Acceso: el correo y la clave de abajo. Usar únicamente datos ficticios.
 */
const { request, abrirCuenta } = require('./lib/comun');

const DEMO = { nombre: 'Abg. Demo Ficticio', email: 'demo.abogado@example.com', password: 'DemoLocal2026' };
const BASE = process.env.API_BASE_URL || 'http://localhost:3000/api';

async function main() {
  if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) throw new Error('Solo se permite contra localhost');
  const credenciales = {
    email: process.env.SMOKE_EMAIL || 'admin@bufete.com',
    password: process.env.SMOKE_PASSWORD || 'admin123',
  };
  const token = (await request('POST', '/auth/login', credenciales)).data?.access_token;
  if (!token) throw new Error('No se pudo iniciar sesión como admin (define SMOKE_EMAIL y SMOKE_PASSWORD)');
  const pedir = async (metodo, ruta, cuerpo, conToken = token) => {
    const r = await request(metodo, ruta, cuerpo, conToken);
    if (r.status >= 400) throw new Error(`${metodo} ${ruta}: ${r.status}`);
    return r.data;
  };
  const usuario = (await pedir('GET', '/usuarios')).find((u) => u.email === DEMO.email);

  if (process.argv.includes('--borrar')) {
    if (!usuario) return console.log('La cuenta demo no existe.');
    const abogado = (await pedir('GET', '/abogados')).find((a) => a.email === DEMO.email);
    if (abogado) {
      // Los expedientes solo los borra su dueño: se entra con la cuenta demo.
      const suyo = (await request('POST', '/auth/login', { email: DEMO.email, password: DEMO.password })).data?.access_token;
      if (!suyo) throw new Error('No se pudo entrar con la cuenta demo para borrar sus datos');
      for (const c of await pedir('GET', '/agente/conversaciones', null, suyo)) await pedir('DELETE', `/agente/conversaciones/${c.id}`, null, suyo);
      for (const a of await pedir('GET', '/admisiones', null, suyo)) await pedir('DELETE', `/admisiones/${a.id}`, null, suyo);
      for (const estado of ['todos', 'archivados']) {
        for (const c of await pedir('GET', `/clientes?estado=${estado}`, null, suyo)) await pedir('DELETE', `/clientes/${c.id}?definitivo=true`, null, suyo);
      }
      await pedir('DELETE', `/abogados/${abogado.id}`);
    }
    await pedir('DELETE', `/usuarios/${usuario.id}`);
    return console.log('Cuenta demo borrada.');
  }
  if (usuario) return console.log(`La cuenta demo ya existe: ${DEMO.email}`);
  const nuevo = await pedir('POST', '/usuarios', {
    nombreCompleto: DEMO.nombre, email: DEMO.email, rol: 'abogado',
  });
  await abrirCuenta(token, nuevo.id, DEMO.password);
  await pedir('POST', '/abogados', { nombre: DEMO.nombre, email: DEMO.email, usuarioId: nuevo.id });
  console.log(`Cuenta demo creada: ${DEMO.email} (la clave está en este script)`);
}

main().catch((e) => {
  console.error(`Error: ${e.message}`);
  process.exitCode = 1;
});
