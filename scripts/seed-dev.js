/**
 * scripts/seed-dev.js
 * Carga de datos iniciales / de prueba ficticios para desarrollo
 * Permite que los endpoints GET y de reportes devuelvan datos estructurados.
 */

const { Client } = require('pg');
const path = require('path');
const fs = require('fs');

// Cargar .env si existe
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  envContent.split(/\r?\n/).forEach((line) => {
    const match = line.match(/^\s*([^#=\s]+)\s*=\s*(.*)\s*$/);
    if (match) {
      const key = match[1].trim();
      let val = match[2].trim().replace(/^["']|["']$/g, '');
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  });
}

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  user: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || 'bufete_dev_123',
  database: process.env.DB_DATABASE || 'bufete_genesis',
};

async function seed() {
  const client = new Client(dbConfig);
  try {
    await client.connect();
    console.log('🌱 Conectado a la base de datos para ejecutar seed...');

    // 0. Asegurar que el usuario admin tenga el hash real de 'admin123' (documentado en INSTALL.md)
    const bcrypt = require('bcrypt');
    const adminHash = await bcrypt.hash('admin123', 10);
    await client.query('UPDATE usuarios SET password = $1 WHERE email = $2;', [adminHash, 'admin@bufete.com']);

    // 1. Obtener Áreas de Derecho y Oficinas existentes
    const areasRes = await client.query('SELECT id, nombre FROM areas_derecho;');
    const oficinasRes = await client.query('SELECT id, nombre FROM oficinas;');
    const tiposCitaRes = await client.query('SELECT id, nombre FROM tipos_cita;');
    const usuariosRes = await client.query('SELECT id, email FROM usuarios LIMIT 1;');

    const areasMap = {};
    areasRes.rows.forEach((r) => (areasMap[r.nombre] = r.id));

    const oficinas = oficinasRes.rows;
    const tiposCita = tiposCitaRes.rows;
    const adminUser = usuariosRes.rows[0];

    // 2. Insertar Tipos de Caso si no existen
    const tiposCasoCount = await client.query('SELECT count(*) FROM tipos_caso;');
    if (parseInt(tiposCasoCount.rows[0].count, 10) === 0) {
      console.log('Insertando tipos de caso...');
      const tiposCasoData = [
        { area: 'Derecho Familiar', nombre: 'Divorcio de Mutuo Acuerdo', desc: 'Trámite voluntario de divorcio' },
        { area: 'Derecho Familiar', nombre: 'Pensión de Asistencia Familiar', desc: 'Fijación de asistencia familiar' },
        { area: 'Derecho Civil', nombre: 'Incumplimiento de Contrato', desc: 'Demandas por obligaciones contractuales' },
        { area: 'Derecho Civil', nombre: 'Saneamiento de Propiedad', desc: 'Regularización de bienes inmuebles' },
        { area: 'Derecho Penal', nombre: 'Defensa Penal General', desc: 'Asistencia y patrocinio en procesos penales' },
        { area: 'Derecho Laboral', nombre: 'Cobro de Beneficios Sociales', desc: 'Liquidación de desahucios y beneficios' },
      ];

      for (const tc of tiposCasoData) {
        const areaId = areasMap[tc.area] || areasRes.rows[0].id;
        await client.query(
          `INSERT INTO tipos_caso (id, area_derecho_id, nombre, descripcion, activo)
           VALUES (gen_random_uuid(), $1, $2, $3, true);`,
          [areaId, tc.nombre, tc.desc]
        );
      }
    }

    // 3. Insertar Abogados si no existen
    const abogadosCount = await client.query('SELECT count(*) FROM abogados;');
    if (parseInt(abogadosCount.rows[0].count, 10) === 0) {
      console.log('Insertando abogados...');
      const abogadosData = [
        {
          nombre: 'Dr. Carlos Mendoza',
          esp: 'Derecho Familiar',
          email: 'cmendoza@bufete.com',
          tel: '72345678',
          oficinaId: oficinas[0]?.id,
          plat: 'whatsapp',
          numWp: '72345678',
        },
        {
          nombre: 'Dra. María López',
          esp: 'Derecho Civil',
          email: 'mlopez@bufete.com',
          tel: '72456789',
          oficinaId: oficinas[0]?.id,
          plat: 'telegram',
          userIdTg: '123456789',
        },
        {
          nombre: 'Dr. Juan Pérez',
          esp: 'Derecho Penal',
          email: 'jperez@bufete.com',
          tel: '72567890',
          oficinaId: oficinas[1]?.id || oficinas[0]?.id,
          plat: 'whatsapp',
          numWp: '72567890',
        },
      ];

      for (const ab of abogadosData) {
        await client.query(
          `INSERT INTO abogados (
            id, nombre, especialidad, email, telefono, oficina_id,
            plataforma_notificacion, user_id_telegram, numero_whatsapp,
            recibir_notificaciones, activo
          ) VALUES (
            gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, true, true
          );`,
          [ab.nombre, ab.esp, ab.email, ab.tel, ab.oficinaId, ab.plat, ab.userIdTg || null, ab.numWp || null]
        );
      }
    }

    // 4. Insertar Clientes si no existen
    const clientesCount = await client.query('SELECT count(*) FROM clientes;');
    if (parseInt(clientesCount.rows[0].count, 10) === 0) {
      console.log('Insertando clientes...');
      const clientesData = [
        { nombre: 'Roberto Sánchez', tel: '70123456', email: 'roberto.sanchez@example.com', plat: 'panel_web' },
        { nombre: 'Laura Gutiérrez', tel: '71234567', email: 'laura.gutierrez@example.com', plat: 'telegram', uid: '987654321' },
        { nombre: 'Marcos Fernández', tel: '72345678', email: 'marcos.fernandez@example.com', plat: 'whatsapp', uid: '72345678' },
        { nombre: 'Ana Morales', tel: '73456789', email: 'ana.morales@example.com', plat: 'panel_web' },
      ];

      for (const cl of clientesData) {
        await client.query(
          `INSERT INTO clientes (id, nombre_completo, telefono, email, plataforma, user_id_plataforma)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5);`,
          [cl.nombre, cl.tel, cl.email, cl.plat, cl.uid || null]
        );
      }
    }

    // 5. Insertar Citas de prueba si no existen
    const citasCount = await client.query('SELECT count(*) FROM citas;');
    if (parseInt(citasCount.rows[0].count, 10) === 0) {
      console.log('Insertando citas de prueba...');
      const clientesRes = await client.query('SELECT id, nombre_completo, telefono FROM clientes;');
      const abogadosRes = await client.query('SELECT id, nombre FROM abogados;');
      const tiposCasoRes = await client.query('SELECT id, area_derecho_id FROM tipos_caso;');

      const citasData = [
        {
          cliente: clientesRes.rows[0],
          abogado: abogadosRes.rows[0],
          tipoCaso: tiposCasoRes.rows[0],
          fecha: '2026-05-18', // Lunes
          hora: '09:00',
          estado: 'confirmada',
          urgencia: 'alta',
          origen: 'panel_web',
          desc: 'Consulta inicial sobre asistencia familiar',
        },
        {
          cliente: clientesRes.rows[1],
          abogado: abogadosRes.rows[1] || abogadosRes.rows[0],
          tipoCaso: tiposCasoRes.rows[1] || tiposCasoRes.rows[0],
          fecha: '2026-05-19', // Martes
          hora: '10:00',
          estado: 'pendiente',
          urgencia: 'media',
          origen: 'chatbot',
          desc: 'Asesoramiento por contrato de arrendamiento',
        },
        {
          cliente: clientesRes.rows[2],
          abogado: abogadosRes.rows[2] || abogadosRes.rows[0],
          tipoCaso: tiposCasoRes.rows[2] || tiposCasoRes.rows[0],
          fecha: '2026-05-20', // Miércoles
          hora: '14:00',
          estado: 'completada',
          urgencia: 'baja',
          origen: 'panel_web',
          desc: 'Revisión documental concluida',
        },
        {
          cliente: clientesRes.rows[3] || clientesRes.rows[0],
          abogado: abogadosRes.rows[0],
          tipoCaso: tiposCasoRes.rows[0],
          fecha: '2026-05-21', // Jueves
          hora: '11:00',
          estado: 'cancelada',
          urgencia: 'media',
          origen: 'chatbot',
          desc: 'Cancelada a solicitud del cliente',
        },
      ];

      for (const c of citasData) {
        await client.query(
          `INSERT INTO citas (
            id, cliente_id, abogado_id, area_derecho_id, tipo_caso_id,
            tipo_cita_id, oficina_id, fecha, hora, descripcion,
            estado, urgencia, origen, telefono_contacto, recordatorio_enviado,
            creado_por_usuario_id, created_at, updated_at
          ) VALUES (
            gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7::date, $8, $9,
            $10, $11, $12, $13, false, $14, NOW(), NOW()
          );`,
          [
            c.cliente.id,
            c.abogado.id,
            c.tipoCaso.area_derecho_id,
            c.tipoCaso.id,
            tiposCita[0]?.id || null,
            oficinas[0]?.id || null,
            c.fecha,
            c.hora,
            c.desc,
            c.estado,
            c.urgencia,
            c.origen,
            c.cliente.telefono,
            adminUser?.id || null,
          ]
        );
      }
    }

    console.log('✅ Seed completado exitosamente.');
  } catch (err) {
    console.error('❌ Error al ejecutar seed:', err);
    throw err;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  seed().catch(() => process.exit(1));
}

module.exports = { seed };
