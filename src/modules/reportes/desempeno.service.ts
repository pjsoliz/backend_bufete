import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { ETAPAS } from "../casos/etapas";
import { MiDesempeno, NivelRecomendacion, ProximoEvento, Recomendacion } from "./desempeno.types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESES_POR_DEFECTO = 6;
const DIAS_SIN_ACTIVIDAD = 30;
const DIAS_PROXIMOS = 15;
const MAX_CASOS_SIN_MOVIMIENTO = 10;
const UMBRAL_CANCELACION = 0.3;
const ORDEN_NIVEL: Record<NivelRecomendacion, number> = { alerta: 0, atencion: 1, info: 2 };

/** Estados de caso que ya no cuentan como activos. */
const NO_ACTIVOS = "('cerrado', 'archivado', 'admision')";

/** Las columnas son `timestamp` sin zona y la base guarda UTC: se pasan a hora de Bolivia antes de tomar el día. */
const diaBo = (col: string): string => `((${col} AT TIME ZONE 'UTC') AT TIME ZONE 'America/La_Paz')::date`;

const num = (v: unknown): number => Number(v ?? 0);

/** Posición de la etapa en el proceso (las desconocidas, al final). */
function ordenDeEtapa(clave: string): number {
  const i = ETAPAS.findIndex((e) => e.clave === clave);
  return i < 0 ? ETAPAS.length : i;
}

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().split("T")[0];
}

/** Primer día del mes que queda `atras` meses antes del mes de `fecha`. */
function primerDiaMesAtras(fecha: string, atras: number): string {
  const [anio, mes] = fecha.split("-").map(Number);
  const d = new Date(Date.UTC(anio, mes - 1 - atras, 1));
  return d.toISOString().split("T")[0];
}

@Injectable()
export class DesempenoService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async getMiDesempeno(alcance: Alcance, abogadoIdQuery?: string, mesesQuery?: string): Promise<MiDesempeno> {
    const meses = this.validarMeses(mesesQuery);
    let abogadoId = alcance;
    if (!abogadoId) {
      if (!abogadoIdQuery) throw new BadRequestException("Indica el abogado con ?abogadoId=");
      if (!UUID.test(abogadoIdQuery)) throw new BadRequestException("abogadoId no es un UUID válido");
      abogadoId = abogadoIdQuery;
    }

    const filasAbogado: { id: string; nombre: string }[] = await this.dataSource.query(
      "SELECT id, nombre FROM abogados WHERE id = $1::uuid",
      [abogadoId],
    );
    if (filasAbogado.length === 0) throw new NotFoundException("Abogado no encontrado");

    const { hoyStr, horaStr } = getFechaHoraBolivia();
    const desde = primerDiaMesAtras(hoyStr, meses - 1);
    const en7Dias = sumarDias(hoyStr, 7);
    const limiteInactividad = sumarDias(hoyStr, -DIAS_SIN_ACTIVIDAD);
    const q = <T>(sql: string, params: unknown[]): Promise<T[]> => this.dataSource.query(sql, params);

    const en15Dias = sumarDias(hoyStr, DIAS_PROXIMOS);
    const [casos, citas, clientes, documentos, ia, porMes, porEstado, porArea, proximas, plazos, audiencias, citasProximas, vencidos, sinMovimiento, sinResultado, etapas] = await Promise.all([
      q<Record<string, unknown>>(
        `SELECT
           count(*) FILTER (WHERE estado NOT IN ${NO_ACTIVOS})::int AS "activos",
           count(*) FILTER (WHERE fecha_inicio BETWEEN $2::date AND $3::date)::int AS "nuevos",
           count(*) FILTER (WHERE estado IN ('cerrado', 'archivado')
             AND fecha_cierre BETWEEN $2::date AND $3::date)::int AS "cerrados",
           count(*) FILTER (WHERE estado NOT IN ${NO_ACTIVOS} AND (nurej IS NULL OR btrim(nurej) = '' OR juzgado IS NULL OR btrim(juzgado) = ''))::int AS "sinNurejJuzgado",
           count(*) FILTER (WHERE estado NOT IN ${NO_ACTIVOS}
             AND ${diaBo(`GREATEST(
               updated_at,
               COALESCE((SELECT max(a.created_at) FROM caso_actuaciones a WHERE a.caso_id = casos.id), updated_at),
               COALESCE((SELECT max(t.updated_at) FROM citas t WHERE t.caso_id = casos.id), updated_at)
             )`)} < $4::date)::int AS "sinActividad"
           FROM casos WHERE abogado_id = $1::uuid`,
        [abogadoId, desde, hoyStr, limiteInactividad],
      ),
      q<Record<string, unknown>>(
        `SELECT
           count(*) FILTER (WHERE fecha <= $3::date)::int AS "total",
           count(*) FILTER (WHERE fecha <= $3::date AND estado = 'completada')::int AS "atendidas",
           count(*) FILTER (WHERE fecha <= $3::date AND estado = 'cancelada')::int AS "canceladas",
           count(*) FILTER (WHERE fecha <= $3::date AND estado = 'no_asistio')::int AS "noAsistio",
           count(*) FILTER (WHERE fecha <= $3::date AND estado IN ('pendiente', 'confirmada')
             AND (fecha < $3::date OR hora < $5::time))::int AS "sinAtender",
           count(*) FILTER (WHERE estado IN ('pendiente', 'confirmada') AND fecha <= $4::date
             AND (fecha > $3::date OR (fecha = $3::date AND hora >= $5::time)))::int AS "proximos7"
           FROM citas WHERE abogado_id = $1::uuid AND ((fecha BETWEEN $2::date AND $3::date) OR fecha > $3::date)`,
        [abogadoId, desde, hoyStr, en7Dias, horaStr],
      ),
      q<Record<string, unknown>>(
        `SELECT
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM casos k WHERE k.cliente_id = c.id AND k.abogado_id = $1::uuid AND k.estado NOT IN ${NO_ACTIVOS})
             OR EXISTS (SELECT 1 FROM citas t WHERE t.cliente_id = c.id AND t.abogado_id = $1::uuid AND t.estado IN ('pendiente', 'confirmada')
               AND (t.fecha > $3::date OR (t.fecha = $3::date AND t.hora >= $4::time))))::int AS "activos",
           count(*) FILTER (WHERE ${diaBo("c.created_at")} BETWEEN $2::date AND $3::date)::int AS "nuevos"
           FROM clientes c WHERE c.abogado_id = $1::uuid`,
        [abogadoId, desde, hoyStr, horaStr],
      ),
      q<Record<string, unknown>>(
        `SELECT count(*)::int AS "pendientes"
           FROM caso_documentos d
           JOIN casos k ON k.id = d.caso_id
           LEFT JOIN anonimizaciones an ON an.documento_id = d.id
          WHERE k.abogado_id = $1::uuid AND k.estado NOT IN ${NO_ACTIVOS} AND d.estado_texto = 'extraido' AND (an.id IS NULL OR an.estado <> 'revisado')`,
        [abogadoId],
      ),
      q<Record<string, unknown>>(
        `SELECT
           (SELECT count(*) FROM ia_analisis x JOIN casos k ON k.id = x.caso_id
             WHERE k.abogado_id = $1::uuid AND ${diaBo("x.created_at")} BETWEEN $2::date AND $3::date)::int AS "analisis",
           (SELECT count(*) FROM ia_borradores x JOIN casos k ON k.id = x.caso_id
             WHERE k.abogado_id = $1::uuid AND ${diaBo("x.created_at")} BETWEEN $2::date AND $3::date)::int AS "borradores",
           (SELECT count(*) FROM ia_revisiones x JOIN casos k ON k.id = x.caso_id
             WHERE k.abogado_id = $1::uuid AND ${diaBo("x.created_at")} BETWEEN $2::date AND $3::date)::int AS "revisiones"`,
        [abogadoId, desde, hoyStr],
      ),
      q<{ mes: string; total: number; atendidas: number; canceladas: number }>(
        `SELECT to_char(fecha, 'YYYY-MM') AS "mes", count(*)::int AS "total",
                count(*) FILTER (WHERE estado = 'completada')::int AS "atendidas",
                count(*) FILTER (WHERE estado = 'cancelada')::int AS "canceladas"
           FROM citas WHERE abogado_id = $1::uuid AND fecha BETWEEN $2::date AND $3::date
          GROUP BY 1`,
        [abogadoId, desde, hoyStr],
      ),
      q<{ estado: string; total: number }>(
        `SELECT estado, count(*)::int AS "total" FROM casos WHERE abogado_id = $1::uuid GROUP BY estado ORDER BY 2 DESC, 1`,
        [abogadoId],
      ),
      q<{ area: string; total: number }>(
        `SELECT COALESCE(ad.nombre, 'Sin área') AS "area", count(*)::int AS "total"
           FROM casos k LEFT JOIN areas_derecho ad ON ad.id = k.area_derecho_id
          WHERE k.abogado_id = $1::uuid GROUP BY 1 ORDER BY 2 DESC, 1`,
        [abogadoId],
      ),
      q<{ id: string; fecha: string; hora: string; cliente: string; tipoCita: string | null; casoCodigo: string | null }>(
        `SELECT t.id, to_char(t.fecha, 'YYYY-MM-DD') AS "fecha", to_char(t.hora, 'HH24:MI') AS "hora",
                c.nombre_completo AS "cliente", tc.nombre AS "tipoCita", k.codigo_caso AS "casoCodigo"
           FROM citas t
           JOIN clientes c ON c.id = t.cliente_id
           LEFT JOIN tipos_cita tc ON tc.id = t.tipo_cita_id
           LEFT JOIN casos k ON k.id = t.caso_id
          WHERE t.abogado_id = $1::uuid AND t.estado IN ('pendiente', 'confirmada')
            AND (t.fecha > $2::date OR (t.fecha = $2::date AND t.hora >= $3::time))
          ORDER BY t.fecha, t.hora LIMIT 5`,
        [abogadoId, hoyStr, horaStr],
      ),
      // Plazos: vencimiento de los casos activos en los próximos 15 días.
      q<{ fecha: string; titulo: string; casoId: string; codigoCaso: string }>(
        `SELECT to_char(k.fecha_proximo_vencimiento, 'YYYY-MM-DD') AS "fecha", k.titulo, k.id AS "casoId", k.codigo_caso AS "codigoCaso"
           FROM casos k
          WHERE k.abogado_id = $1::uuid AND k.estado NOT IN ${NO_ACTIVOS}
            AND k.fecha_proximo_vencimiento BETWEEN $2::date AND $3::date`,
        [abogadoId, hoyStr, en15Dias],
      ),
      // Audiencias registradas como actuación con fecha futura (si existen).
      q<{ fecha: string; titulo: string; casoId: string; codigoCaso: string }>(
        `SELECT to_char(a.fecha, 'YYYY-MM-DD') AS "fecha", a.titulo, k.id AS "casoId", k.codigo_caso AS "codigoCaso"
           FROM caso_actuaciones a JOIN casos k ON k.id = a.caso_id
          WHERE k.abogado_id = $1::uuid AND k.estado NOT IN ${NO_ACTIVOS}
            AND a.tipo = 'audiencia' AND a.fecha BETWEEN $2::date AND $3::date`,
        [abogadoId, hoyStr, en15Dias],
      ),
      // Citas pendientes o confirmadas de los próximos 15 días; las de tipo «audiencia» se marcan aparte.
      q<{ id: string; fecha: string; hora: string; cliente: string; tipoCita: string | null; casoId: string | null; codigoCaso: string | null }>(
        `SELECT t.id, to_char(t.fecha, 'YYYY-MM-DD') AS "fecha", to_char(t.hora, 'HH24:MI') AS "hora",
                c.nombre_completo AS "cliente", tc.nombre AS "tipoCita", k.id AS "casoId", k.codigo_caso AS "codigoCaso"
           FROM citas t
           JOIN clientes c ON c.id = t.cliente_id
           LEFT JOIN tipos_cita tc ON tc.id = t.tipo_cita_id
           LEFT JOIN casos k ON k.id = t.caso_id
          WHERE t.abogado_id = $1::uuid AND t.estado IN ('pendiente', 'confirmada')
            AND (t.fecha > $2::date OR (t.fecha = $2::date AND t.hora >= $4::time)) AND t.fecha <= $3::date`,
        [abogadoId, hoyStr, en15Dias, horaStr],
      ),
      q<{ total: number }>(
        `SELECT count(*)::int AS "total" FROM casos
          WHERE abogado_id = $1::uuid AND estado NOT IN ${NO_ACTIVOS}
            AND fecha_proximo_vencimiento < $2::date`,
        [abogadoId, hoyStr],
      ),
      q<{ casoId: string; codigoCaso: string; titulo: string; diasSinMovimiento: number }>(
        `SELECT k.id AS "casoId", k.codigo_caso AS "codigoCaso", k.titulo,
                ($2::date - ${diaBo("COALESCE((SELECT max(a.created_at) FROM caso_actuaciones a WHERE a.caso_id = k.id), k.created_at)")})::int AS "diasSinMovimiento"
           FROM casos k
          WHERE k.abogado_id = $1::uuid AND k.estado NOT IN ${NO_ACTIVOS}
            AND ($2::date - ${diaBo("COALESCE((SELECT max(a.created_at) FROM caso_actuaciones a WHERE a.caso_id = k.id), k.created_at)")}) > $3::int
          ORDER BY "diasSinMovimiento" DESC, k.codigo_caso LIMIT $4::int`,
        [abogadoId, hoyStr, DIAS_SIN_ACTIVIDAD, MAX_CASOS_SIN_MOVIMIENTO],
      ),
      q<{ total: number }>(
        `SELECT count(*)::int AS "total" FROM citas
          WHERE abogado_id = $1::uuid AND estado IN ('pendiente', 'confirmada')
            AND (fecha < $2::date OR (fecha = $2::date AND hora < $3::time))`,
        [abogadoId, hoyStr, horaStr],
      ),
      // Tramos de cada caso: desde que entró a una etapa hasta que entró a la siguiente (la actual, hasta cerrarse u hoy).
      q<{ etapa: string; dias: number }>(
        `WITH ev AS (
            SELECT k.id AS caso_id, 'inicio'::text AS etapa, k.fecha_inicio AS desde, 0 AS ord, k.created_at AS orden
              FROM casos k WHERE k.abogado_id = $1::uuid AND k.estado <> 'admision'
            UNION ALL
            SELECT a.caso_id, a.etapa, COALESCE(a.fecha, ${diaBo("a.created_at")}), 1, a.created_at
              FROM caso_actuaciones a JOIN casos k ON k.id = a.caso_id
             WHERE k.abogado_id = $1::uuid AND k.estado <> 'admision' AND a.tipo = 'cambio_etapa'
          ), tramos AS (
            SELECT e.etapa, e.desde,
                   COALESCE(lead(e.desde) OVER (PARTITION BY e.caso_id ORDER BY e.desde, e.ord, e.orden),
                            COALESCE(k.fecha_cierre, $2::date)) AS hasta
              FROM ev e JOIN casos k ON k.id = e.caso_id
          )
          SELECT etapa, round(avg(GREATEST(hasta - desde, 0)))::int AS "dias" FROM tramos GROUP BY etapa`,
        [abogadoId, hoyStr],
      ),
    ]);

    const c = casos[0];
    const ci = citas[0];
    const cl = clientes[0];
    const u = ia[0];
    const atendidas = num(ci.atendidas);
    const canceladas = num(ci.canceladas);
    // Las citas pasadas que siguen pendientes o confirmadas nunca se marcaron como atendidas: cuentan como no atendidas.
    const baseAsistencia = atendidas + canceladas + num(ci.noAsistio) + num(ci.sinAtender);
    const citasPeriodo = this.citasEnPeriodo(porMes);
    const documentosPendientes = num(documentos[0].pendientes);

    const mapaMes = new Map(porMes.map((m) => [m.mes, m]));
    const citasPorMes = Array.from({ length: meses }, (_, i) => {
      const mes = primerDiaMesAtras(hoyStr, meses - 1 - i).slice(0, 7);
      const m = mapaMes.get(mes);
      return { mes, total: num(m?.total), atendidas: num(m?.atendidas), canceladas: num(m?.canceladas) };
    });

    return {
      abogado: { id: filasAbogado[0].id, nombreCompleto: filasAbogado[0].nombre },
      periodo: { desde, hasta: hoyStr, meses },
      resumen: {
        casosActivos: num(c.activos),
        casosNuevosPeriodo: num(c.nuevos),
        casosCerradosPeriodo: num(c.cerrados),
        citasPeriodo,
        citasAtendidas: atendidas,
        citasCanceladas: canceladas,
        tasaAsistencia: baseAsistencia > 0 ? atendidas / baseAsistencia : null,
        clientesActivos: num(cl.activos),
        clientesNuevosPeriodo: num(cl.nuevos),
        documentosPendientesRevision: documentosPendientes,
        usoIa: { analisis: num(u.analisis), borradores: num(u.borradores), revisiones: num(u.revisiones) },
      },
      citasPorMes,
      casosPorEstado: porEstado.map((e) => ({ estado: e.estado, total: num(e.total) })),
      casosPorArea: porArea.map((t) => ({ area: t.area, total: num(t.total) })),
      proximasCitas: proximas,
      proximos: this.armarProximos(plazos, audiencias, citasProximas),
      plazosVencidos: num(vencidos[0]?.total),
      casosSinMovimiento: sinMovimiento.map((s) => ({ ...s, diasSinMovimiento: num(s.diasSinMovimiento) })),
      citasSinResultado: num(sinResultado[0]?.total),
      diasPromedioPorEtapa: etapas
        .map((e) => ({ etapa: e.etapa, dias: num(e.dias) }))
        .sort((a, b) => ordenDeEtapa(a.etapa) - ordenDeEtapa(b.etapa)),
      recomendaciones: this.recomendar({
        sinActividad: num(c.sinActividad),
        sinNurejJuzgado: num(c.sinNurejJuzgado),
        documentosPendientes,
        citasPeriodo,
        canceladas,
        proximos7: num(ci.proximos7),
      }),
    };
  }

  /** Une plazos, audiencias y citas de los próximos 15 días, ordenados por fecha y hora (los plazos, sin hora, primero). */
  private armarProximos(
    plazos: { fecha: string; titulo: string; casoId: string; codigoCaso: string }[],
    audienciasActuacion: { fecha: string; titulo: string; casoId: string; codigoCaso: string }[],
    citas: { id: string; fecha: string; hora: string; cliente: string; tipoCita: string | null; casoId: string | null; codigoCaso: string | null }[],
  ): ProximoEvento[] {
    const lista: ProximoEvento[] = [
      ...plazos.map((p) => ({
        tipo: "plazo" as const,
        fecha: p.fecha,
        hora: null,
        titulo: `Vence el plazo: ${p.titulo}`,
        casoId: p.casoId,
        codigoCaso: p.codigoCaso,
        citaId: null,
      })),
      ...audienciasActuacion.map((a) => ({
        tipo: "audiencia" as const,
        fecha: a.fecha,
        hora: null,
        titulo: a.titulo,
        casoId: a.casoId,
        codigoCaso: a.codigoCaso,
        citaId: null,
      })),
      ...citas.map((c) => {
        const esAudiencia = (c.tipoCita ?? "").toLowerCase().includes("audiencia");
        return {
          tipo: esAudiencia ? ("audiencia" as const) : ("cita" as const),
          fecha: c.fecha,
          hora: c.hora,
          titulo: `${esAudiencia ? "Audiencia" : (c.tipoCita ?? "Cita")} con ${c.cliente}`,
          casoId: c.casoId,
          codigoCaso: c.codigoCaso,
          citaId: c.id,
        };
      }),
    ];
    return lista.sort(
      (a, b) =>
        a.fecha.localeCompare(b.fecha) ||
        (a.hora ?? "").localeCompare(b.hora ?? "") ||
        a.titulo.localeCompare(b.titulo, "es"),
    );
  }

  private citasEnPeriodo(porMes: { total: number }[]): number {
    return porMes.reduce((suma, m) => suma + num(m.total), 0);
  }

  private validarMeses(valor?: string): number {
    if (valor === undefined || valor === "") return MESES_POR_DEFECTO;
    const n = Number(valor);
    if (!Number.isInteger(n) || n < 3 || n > 12) {
      throw new BadRequestException("meses debe ser un entero entre 3 y 12");
    }
    return n;
  }

  /** Reglas deterministas (sin IA y sin datos personales: solo conteos). Máximo 5, de mayor a menor gravedad. */
  private recomendar(d: {
    sinActividad: number;
    sinNurejJuzgado: number;
    documentosPendientes: number;
    citasPeriodo: number;
    canceladas: number;
    proximos7: number;
  }): Recomendacion[] {
    const lista: Recomendacion[] = [];
    if (d.citasPeriodo >= 3 && d.canceladas / d.citasPeriodo > UMBRAL_CANCELACION) {
      lista.push({
        nivel: "alerta",
        titulo: "Tasa de cancelación alta",
        detalle: `${d.canceladas} de ${d.citasPeriodo} citas del periodo se cancelaron (${Math.round((d.canceladas / d.citasPeriodo) * 100)} %).`,
        enlace: "/citas",
      });
    }
    if (d.sinActividad > 0) {
      lista.push({
        nivel: "atencion",
        titulo: "Casos sin actividad reciente",
        detalle: `${d.sinActividad} caso(s) activo(s) sin movimiento hace más de ${DIAS_SIN_ACTIVIDAD} días.`,
        enlace: "/casos",
      });
    }
    if (d.documentosPendientes > 0) {
      lista.push({
        nivel: "atencion",
        titulo: "Documentos por revisar",
        detalle: `${d.documentosPendientes} documento(s) con la anonimización sin revisar.`,
        enlace: "/casos",
      });
    }
    if (d.sinNurejJuzgado > 0) {
      lista.push({
        nivel: "atencion",
        titulo: "Casos sin NUREJ o juzgado",
        detalle: `${d.sinNurejJuzgado} caso(s) activo(s) sin NUREJ o sin juzgado registrado.`,
        enlace: "/casos",
      });
    }
    if (d.proximos7 === 0) {
      lista.push({
        nivel: "info",
        titulo: "Sin citas en los próximos 7 días",
        detalle: "No hay citas pendientes ni confirmadas para la próxima semana.",
        enlace: "/citas",
      });
    }
    if (lista.length === 0) {
      lista.push({
        nivel: "info",
        titulo: "Todo al día",
        detalle: "No hay pendientes que requieran atención. Buen trabajo.",
        enlace: null,
      });
    }
    return lista.sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel]).slice(0, 5);
  }
}
