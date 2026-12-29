/**
 * Tablas de la exportación: siempre filtradas por la ficha del abogado ($1). El alias de cada columna es su título en el
 * CSV y su clave en datos.json. No salen rutas internas, huellas ni los textos anonimizados.
 */
export const CONSULTAS = {
  clientes: `SELECT id, nombre_completo AS nombre, ci, ci_extension AS extension, telefono, email AS correo, direccion,
      to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento, estado_civil, ocupacion, notas,
      to_char(created_at, 'YYYY-MM-DD HH24:MI') AS creado, to_char(archivado_en, 'YYYY-MM-DD HH24:MI') AS archivado
    FROM clientes WHERE abogado_id = $1 ORDER BY nombre_completo, id`,
  // Una admisión sin confirmar es un caso que todavía no tiene cliente: también sale.
  casos: `SELECT k.id, k.codigo_caso AS codigo, k.titulo, c.nombre_completo AS cliente, k.cliente_id, k.descripcion, a.nombre AS area,
      t.nombre AS tipo, k.estado, k.etapa_procesal AS etapa, k.nurej, k.juzgado, to_char(k.fecha_inicio, 'YYYY-MM-DD') AS inicio,
      to_char(k.fecha_proximo_vencimiento, 'YYYY-MM-DD') AS proximo_vencimiento, to_char(k.fecha_cierre, 'YYYY-MM-DD') AS cierre,
      to_char(k.ia_consentimiento_en, 'YYYY-MM-DD HH24:MI') AS autorizacion_ia, to_char(k.created_at, 'YYYY-MM-DD HH24:MI') AS creado
    FROM casos k LEFT JOIN clientes c ON c.id = k.cliente_id
    LEFT JOIN areas_derecho a ON a.id = k.area_derecho_id LEFT JOIN tipos_caso t ON t.id = k.tipo_caso_id
    WHERE k.abogado_id = $1 ORDER BY k.created_at, k.id`,
  actuaciones: `SELECT x.id, k.codigo_caso AS caso, to_char(x.fecha, 'YYYY-MM-DD') AS fecha, x.ambito, x.tipo, x.titulo, x.descripcion,
      x.etapa, x.etapa_anterior, to_char(x.created_at, 'YYYY-MM-DD HH24:MI') AS registrado
    FROM caso_actuaciones x JOIN casos k ON k.id = x.caso_id WHERE k.abogado_id = $1 ORDER BY k.created_at, x.created_at, x.id`,
  citas: `SELECT t.id, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, to_char(t.hora, 'HH24:MI') AS hora, c.nombre_completo AS cliente,
      k.codigo_caso AS caso, tc.nombre AS tipo, t.estado, t.descripcion, t.notas_adicionales AS notas, t.telefono_contacto AS telefono,
      t.motivo_cancelacion, to_char(t.created_at, 'YYYY-MM-DD HH24:MI') AS creado
    FROM citas t JOIN clientes c ON c.id = t.cliente_id LEFT JOIN casos k ON k.id = t.caso_id
    LEFT JOIN tipos_cita tc ON tc.id = t.tipo_cita_id WHERE t.abogado_id = $1 ORDER BY t.fecha, t.hora, t.id`,
  bloqueos: `SELECT id, to_char(fecha_inicio, 'YYYY-MM-DD') AS desde, to_char(fecha_fin, 'YYYY-MM-DD') AS hasta,
      to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin, motivo
    FROM bloqueos_horario WHERE abogado_id = $1 ORDER BY fecha_inicio, id`,
  documentos: `SELECT d.id, k.codigo_caso AS caso, d.nombre_archivo AS nombre, d.tipo_documento AS tipo, d.tamano_bytes AS bytes,
      to_char(d.created_at, 'YYYY-MM-DD HH24:MI') AS subido, d.ruta_archivo AS ruta
    FROM caso_documentos d JOIN casos k ON k.id = d.caso_id WHERE k.abogado_id = $1 ORDER BY k.created_at, d.created_at, d.id`,
} as const;

export type Tabla = keyof typeof CONSULTAS;

/** Columnas de cada CSV, en orden. */
export const COLUMNAS: Record<Tabla, string[]> = {
  clientes: ["nombre", "ci", "extension", "telefono", "correo", "direccion", "fecha_nacimiento", "estado_civil", "ocupacion", "notas", "creado", "archivado"],
  casos: ["codigo", "titulo", "cliente", "area", "tipo", "estado", "etapa", "nurej", "juzgado", "inicio", "proximo_vencimiento", "cierre", "descripcion", "autorizacion_ia", "creado"],
  actuaciones: ["caso", "fecha", "ambito", "tipo", "titulo", "descripcion", "etapa_anterior", "etapa", "registrado"],
  citas: ["fecha", "hora", "cliente", "caso", "tipo", "estado", "descripcion", "notas", "telefono", "motivo_cancelacion", "creado"],
  bloqueos: ["desde", "hasta", "hora_inicio", "hora_fin", "motivo"],
  documentos: ["caso", "nombre", "tipo", "bytes", "subido", "archivo"],
};
