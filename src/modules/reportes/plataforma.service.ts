import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { getFechaHoraBolivia } from "../citas/citas.constants";

const MESES_POR_DEFECTO = 6;
const DIAS_EN_USO = 30;

export interface CuentaPlataforma {
  usuarioId: string;
  nombre: string;
  email: string;
  activo: boolean;
  altaEn: string;
  ultimoAcceso: string | null;
  /** Consumo de IA en el mes en curso. */
  tokensMes: number;
  tareasMes: number;
}

export interface MesPlataforma {
  /** YYYY-MM */
  mes: string;
  altas: number;
  tokens: number;
  tareas: number;
}

export interface ResumenPlataforma {
  cuentas: {
    total: number;
    activas: number;
    suspendidas: number;
    /** Activas que entraron en los últimos 30 días. */
    enUso: number;
    /** Activas que todavía no han entrado nunca. */
    sinEstrenar: number;
  };
  /** `costoMesUsd`: estimado con IA_COSTO_USD_MILLON_*; null si no están definidas. */
  ia: { tokensMes: number; tareasMes: number; fallidasMes: number; costoMesUsd: number | null };
  porMes: MesPlataforma[];
  porCuenta: CuentaPlataforma[];
}

/** `usuarios` guarda `timestamp` sin zona en UTC; `ia_auditoria.fecha` ya lleva zona. */
const mesDeAlta = "to_char((u.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/La_Paz', 'YYYY-MM')";
const mesDeUso = "to_char(i.fecha AT TIME ZONE 'America/La_Paz', 'YYYY-MM')";
/** Las llamadas al modelo gastan tokens; el resto de la auditoría (ver, listar…) no cuenta. */
const LLAMADA = "(i.tokens_entrada + i.tokens_salida) > 0";

/**
 * Analíticas del administrador. Solo lee cuentas (`usuarios`) y cifras de consumo (`ia_auditoria`): nunca clientes, casos,
 * citas, documentos ni conversaciones, ni siquiera cuántos tiene cada abogado.
 */
@Injectable()
export class PlataformaService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  async resumen(mesesQuery?: string): Promise<ResumenPlataforma> {
    const meses = this.validarMeses(mesesQuery);
    const mesActual = getFechaHoraBolivia().hoyStr.slice(0, 7);
    const q = <T>(sql: string, parametros: unknown[]): Promise<T[]> => this.dataSource.query(sql, parametros);

    const [cuentas, ia, porMes, porCuenta] = await Promise.all([
      q<ResumenPlataforma["cuentas"]>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE activo)::int AS activas,
                count(*) FILTER (WHERE NOT activo)::int AS suspendidas,
                count(*) FILTER (WHERE activo AND ultimo_acceso >= (now() AT TIME ZONE 'UTC') - make_interval(days => $1))::int AS "enUso",
                count(*) FILTER (WHERE activo AND ultimo_acceso IS NULL)::int AS "sinEstrenar"
           FROM usuarios WHERE rol = 'abogado'`,
        [DIAS_EN_USO],
      ),
      q<{ entrada: number; salida: number; tareasMes: number; fallidasMes: number }>(
        `SELECT COALESCE(sum(i.tokens_entrada), 0)::int AS entrada, COALESCE(sum(i.tokens_salida), 0)::int AS salida,
                count(*) FILTER (WHERE ${LLAMADA})::int AS "tareasMes",
                count(*) FILTER (WHERE ${LLAMADA} AND i.resultado <> 'ok')::int AS "fallidasMes"
           FROM ia_auditoria i WHERE ${mesDeUso} = $1`,
        [mesActual],
      ),
      q<MesPlataforma>(
        `WITH meses AS (
           SELECT to_char(m, 'YYYY-MM') AS mes
             FROM generate_series(to_date($1, 'YYYY-MM') - make_interval(months => $2 - 1), to_date($1, 'YYYY-MM'), '1 month') m
         ), altas AS (
           SELECT ${mesDeAlta} AS mes, count(*)::int AS n FROM usuarios u WHERE u.rol = 'abogado' GROUP BY 1
         ), uso AS (
           SELECT ${mesDeUso} AS mes, sum(i.tokens_entrada + i.tokens_salida)::int AS tokens, count(*)::int AS tareas
             FROM ia_auditoria i WHERE ${LLAMADA} GROUP BY 1
         )
         SELECT m.mes, COALESCE(a.n, 0) AS altas, COALESCE(s.tokens, 0) AS tokens, COALESCE(s.tareas, 0) AS tareas
           FROM meses m LEFT JOIN altas a USING (mes) LEFT JOIN uso s USING (mes) ORDER BY m.mes`,
        [mesActual, meses],
      ),
      q<CuentaPlataforma>(
        `SELECT u.id AS "usuarioId", u.nombre_completo AS nombre, u.email, u.activo,
                to_char(u.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "altaEn",
                to_char(u.ultimo_acceso, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "ultimoAcceso",
                COALESCE(sum(i.tokens_entrada + i.tokens_salida), 0)::int AS "tokensMes",
                count(i.id) FILTER (WHERE ${LLAMADA})::int AS "tareasMes"
           FROM usuarios u
           LEFT JOIN ia_auditoria i ON i.usuario_id = u.id AND ${mesDeUso} = $1
          WHERE u.rol = 'abogado'
          GROUP BY u.id
          ORDER BY "tokensMes" DESC, u.nombre_completo`,
        [mesActual],
      ),
    ]);
    const { entrada, salida, ...tareas } = ia[0];
    return {
      cuentas: cuentas[0],
      ia: { tokensMes: entrada + salida, ...tareas, costoMesUsd: this.costoUsd(entrada, salida) },
      porMes,
      porCuenta,
    };
  }

  private costoUsd(entrada: number, salida: number): number | null {
    const tarifas = ["IA_COSTO_USD_MILLON_ENTRADA", "IA_COSTO_USD_MILLON_SALIDA"].map((n) => this.config.get<string>(n));
    if (tarifas.some((t) => t === undefined || t === "")) return null;
    return Math.round((entrada * Number(tarifas[0]) + salida * Number(tarifas[1])) / 10_000) / 100;
  }

  private validarMeses(valor?: string): number {
    if (valor === undefined || valor === "") return MESES_POR_DEFECTO;
    const n = Number(valor);
    if (!Number.isInteger(n) || n < 3 || n > 12) throw new BadRequestException("meses debe ser un entero entre 3 y 12");
    return n;
  }
}
