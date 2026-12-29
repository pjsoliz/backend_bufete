import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { AjustarSuscripcionDto, RegistrarPagoDto } from "./dto/suscripcion.dto";
import {
  BloqueoIa,
  CuentaSuscripcion,
  DIAS_GRACIA,
  DIAS_POR_VENCER,
  DIAS_PRUEBA,
  EstadoSuscripcion,
  FaseSuscripcion,
  PagoVista,
  ResumenSuscripciones,
} from "./suscripciones.types";

/** Meses de la gráfica de ingresos. */
const MESES_INGRESOS = 12;
/** La fecha de vencimiento no puede pasar de aquí: evita un año mal tecleado. */
const MAX_ANIOS = 5;

interface FilaCuenta {
  usuarioId: string;
  nombre: string;
  email: string;
  activo: boolean;
  planId: string | null;
  planNombre: string | null;
  precioMensual: number | null;
  tokensMes: number | null;
  enPrueba: boolean | null;
  venceEl: string | null;
  diasRestantes: number | null;
  soloLecturaDesde: string | null;
  tokensUsados: number;
}

interface FilaSuscripcion {
  planId: string;
  enPrueba: boolean;
  venceEl: string;
}

const dia = (columna: string): string => `to_char(${columna}, 'YYYY-MM-DD')`;
const MES_DE_USO = "to_char(i.fecha AT TIME ZONE 'America/La_Paz', 'YYYY-MM')";
const LEER_SUSCRIPCION = `SELECT plan_id AS "planId", en_prueba AS "enPrueba", ${dia("vence_el")} AS "venceEl"
                            FROM suscripciones WHERE usuario_id = $1`;

export function estadoDe(diasRestantes: number | null, enPrueba: boolean): EstadoSuscripcion {
  if (diasRestantes === null) return "sin_plan";
  if (diasRestantes < 0) return "vencida";
  if (diasRestantes <= DIAS_POR_VENCER) return "por_vencer";
  return enPrueba ? "en_prueba" : "al_dia";
}

export function faseDe(diasRestantes: number | null): FaseSuscripcion {
  if (diasRestantes === null) return "gracia";
  if (diasRestantes >= 0) return "vigente";
  return diasRestantes >= -DIAS_GRACIA ? "gracia" : "lectura";
}

/** ¿Es una fecha real del calendario? El patrón del DTO deja pasar 2026-02-31. */
function fechaReal(fecha: string): boolean {
  const d = new Date(`${fecha}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(fecha);
}

/** Suscripciones y pagos de las cuentas de abogado. No lee nada de sus expedientes. */
@Injectable()
export class SuscripcionesService {
  private readonly logger = new Logger(SuscripcionesService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async resumen(): Promise<ResumenSuscripciones> {
    const hoy = getFechaHoraBolivia().hoyStr;
    const [cuentas, ingresosPorMes] = await Promise.all([
      this.cuentas(hoy),
      this.dataSource.query(
        `SELECT to_char(m, 'YYYY-MM') AS mes, COALESCE(sum(p.monto), 0)::float8 AS monto
           FROM generate_series(date_trunc('month', $1::date) - make_interval(months => $2 - 1), date_trunc('month', $1::date), '1 month') m
           LEFT JOIN pagos_suscripcion p ON date_trunc('month', p.pagado_el) = m AND p.anulado_en IS NULL
          GROUP BY m ORDER BY m`,
        [hoy, MESES_INGRESOS],
      ) as Promise<{ mes: string; monto: number }[]>,
    ]);
    const contar = (estado: EstadoSuscripcion): number => cuentas.filter((c) => c.activo && c.estado === estado).length;
    return {
      resumen: {
        alDia: contar("al_dia"),
        enPrueba: contar("en_prueba"),
        porVencer: contar("por_vencer"),
        vencidas: contar("vencida"),
        sinPlan: contar("sin_plan"),
        ingresosMes: ingresosPorMes[ingresosPorMes.length - 1]?.monto ?? 0,
        ingresoMensualPrevisto: cuentas
          .filter((c) => c.activo && !c.enPrueba && (c.diasRestantes ?? -1) >= 0)
          .reduce((suma, c) => suma + (c.plan?.precioMensual ?? 0), 0),
      },
      ingresosPorMes,
      cuentas,
    };
  }

  /** Cuenta nueva: prueba con el plan activo más barato. Se llama dentro de la transacción que crea el usuario. */
  async iniciarPrueba(em: EntityManager, usuarioId: string): Promise<void> {
    await em.query(
      `INSERT INTO suscripciones (usuario_id, plan_id, en_prueba, vence_el)
       SELECT $1, p.id, TRUE, $2::date + $3::int FROM planes p WHERE p.activo ORDER BY p.precio_mensual, p.nombre LIMIT 1
       ON CONFLICT (usuario_id) DO NOTHING`,
      [usuarioId, getFechaHoraBolivia().hoyStr, DIAS_PRUEBA],
    );
  }

  async ajustar(usuarioId: string, dto: AjustarSuscripcionDto, adminId: string): Promise<CuentaSuscripcion> {
    const hoy = getFechaHoraBolivia().hoyStr;
    const limite = `${Number(hoy.slice(0, 4)) + MAX_ANIOS}${hoy.slice(4)}`;
    if (!fechaReal(dto.venceEl) || dto.venceEl > limite) throw new BadRequestException("La fecha de vencimiento no es válida");
    await this.dataSource.transaction(async (em) => {
      await this.bloquearCuenta(em, usuarioId);
      const actual = await this.leer(em, usuarioId);
      await this.asegurarPlan(em, dto.planId, actual?.planId);
      await this.guardar(em, usuarioId, dto);
    });
    this.logger.log(`El administrador ${adminId} ajustó la suscripción de ${usuarioId}: vence ${dto.venceEl}`);
    return this.cuenta(usuarioId);
  }

  /**
   * Registra un pago ya recibido y extiende la suscripción: a continuación de lo que quede vigente o, si venció, desde hoy.
   * El plan elegido rige desde ya.
   */
  async registrarPago(usuarioId: string, dto: RegistrarPagoDto, adminId: string): Promise<CuentaSuscripcion> {
    const hoy = getFechaHoraBolivia().hoyStr;
    const pagadoEl = dto.pagadoEl ?? hoy;
    if (!fechaReal(pagadoEl) || pagadoEl > hoy) throw new BadRequestException("La fecha del pago no puede ser futura");
    await this.dataSource.transaction(async (em) => {
      const cuentaNombre = await this.bloquearCuenta(em, usuarioId);
      const anterior = await this.leer(em, usuarioId);
      const planNombre = await this.asegurarPlan(em, dto.planId, anterior?.planId);
      const [cubre]: { desde: string; hasta: string }[] = await em.query(
        `SELECT ${dia("d")} AS desde, ${dia("d + make_interval(months => $3) - interval '1 day'")} AS hasta
           FROM (SELECT GREATEST($1::date, $2::date + 1) AS d) x`,
        [hoy, anterior?.venceEl ?? null, dto.meses],
      );
      await this.guardar(em, usuarioId, { planId: dto.planId, enPrueba: false, venceEl: cubre.hasta });
      await em.query(
        `INSERT INTO pagos_suscripcion (usuario_id, cuenta_nombre, plan_id, plan_nombre, meses, monto, metodo, referencia, pagado_el,
                                        cubre_desde, cubre_hasta, anterior_plan_id, anterior_en_prueba, anterior_vence_el, registrado_por, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, clock_timestamp())`,
        [
          usuarioId, cuentaNombre, dto.planId, planNombre, dto.meses, dto.monto, dto.metodo, dto.referencia?.trim() || null, pagadoEl,
          cubre.desde, cubre.hasta, anterior?.planId ?? null, anterior?.enPrueba ?? null, anterior?.venceEl ?? null, adminId,
        ],
      );
    });
    this.logger.log(`El administrador ${adminId} registró un pago de ${dto.meses} mes(es) para la cuenta ${usuarioId}`);
    return this.cuenta(usuarioId);
  }

  async pagos(usuarioId: string): Promise<PagoVista[]> {
    await this.cuenta(usuarioId);
    const filas: (PagoVista & { planId: string })[] = await this.dataSource.query(
      `SELECT id, plan_nombre AS plan, plan_id AS "planId", meses, monto::float8 AS monto, metodo, referencia, ${dia("pagado_el")} AS "pagadoEl",
              ${dia("cubre_desde")} AS "cubreDesde", ${dia("cubre_hasta")} AS "cubreHasta",
              anulado_en IS NOT NULL AS anulado, anulado_motivo AS "anuladoMotivo"
         FROM pagos_suscripcion WHERE usuario_id = $1 ORDER BY created_at DESC`,
      [usuarioId],
    );
    const actual = await this.leer(this.dataSource.manager, usuarioId);
    const ultimo = filas.find((p) => !p.anulado);
    return filas.map(({ planId, ...p }) => ({
      ...p,
      anulable: p.id === ultimo?.id && actual?.venceEl === p.cubreHasta && actual.planId === planId && !actual.enPrueba,
    }));
  }

  /** Anula el último pago (error al registrarlo) y devuelve la suscripción a como estaba antes. */
  async anularPago(pagoId: string, motivo: string, adminId: string): Promise<CuentaSuscripcion> {
    const [dueno]: { usuario_id: string | null }[] = await this.dataSource.query("SELECT usuario_id FROM pagos_suscripcion WHERE id = $1", [pagoId]);
    if (!dueno?.usuario_id) throw new NotFoundException("El pago no existe");
    const usuarioId = dueno.usuario_id;
    await this.dataSource.transaction(async (em) => {
      await this.bloquearCuenta(em, usuarioId);
      const [pago]: { id: string; planId: string; hasta: string; antPlan: string | null; antPrueba: boolean | null; antVence: string | null }[] =
        await em.query(
          `SELECT id, plan_id AS "planId", ${dia("cubre_hasta")} AS hasta, anterior_plan_id AS "antPlan", anterior_en_prueba AS "antPrueba",
                  ${dia("anterior_vence_el")} AS "antVence"
             FROM pagos_suscripcion WHERE usuario_id = $1 AND anulado_en IS NULL ORDER BY created_at DESC LIMIT 1`,
          [usuarioId],
        );
      if (pago?.id !== pagoId) throw new ConflictException("Solo se puede anular el último pago vigente");
      const actual = await this.leer(em, usuarioId);
      if (actual?.venceEl !== pago.hasta || actual.planId !== pago.planId || actual.enPrueba) {
        throw new ConflictException("La suscripción se ajustó después de este pago: corrige la fecha a mano");
      }
      if (pago.antPlan && pago.antVence) {
        await this.guardar(em, usuarioId, { planId: pago.antPlan, enPrueba: pago.antPrueba ?? false, venceEl: pago.antVence });
      } else {
        await em.query("DELETE FROM suscripciones WHERE usuario_id = $1", [usuarioId]);
      }
      await em.query(
        "UPDATE pagos_suscripcion SET anulado_en = CURRENT_TIMESTAMP, anulado_por = $2, anulado_motivo = $3 WHERE id = $1",
        [pagoId, adminId, motivo.trim()],
      );
    });
    this.logger.log(`El administrador ${adminId} anuló el pago ${pagoId}`);
    return this.cuenta(usuarioId);
  }

  /**
   * ¿Puede la cuenta gastar `estimado` tokens más? null = sí. Sin suscripción vigente no hay IA; el resto del sistema sigue
   * abierto. El mes es el calendario de Bolivia, igual que en las analíticas.
   */
  async bloqueoIa(usuarioId: string, estimado: number): Promise<BloqueoIa | null> {
    const { hoyStr } = getFechaHoraBolivia();
    const inicioDelMes = new Date(`${hoyStr.slice(0, 7)}-01T04:00:00.000Z`);
    const [fila]: { cupo: number; usados: string }[] = await this.dataSource.query(
      `SELECT p.tokens_mes AS cupo,
              (SELECT COALESCE(sum(i.tokens_entrada + i.tokens_salida), 0) FROM ia_auditoria i WHERE i.usuario_id = $1 AND i.fecha >= $3) AS usados
         FROM suscripciones s JOIN planes p ON p.id = s.plan_id
        WHERE s.usuario_id = $1 AND s.vence_el >= $2::date`,
      [usuarioId, hoyStr, inicioDelMes],
    );
    if (!fila) return "suscripcion_vencida";
    return Number(fila.usados) + estimado > fila.cupo ? "cupo_mensual" : null;
  }

  /** Se consulta en cada escritura de un abogado (ver SoloLecturaGuard). */
  async enSoloLectura(usuarioId: string): Promise<boolean> {
    const [fila]: { dias: number }[] = await this.dataSource.query(
      "SELECT vence_el - $2::date AS dias FROM suscripciones WHERE usuario_id = $1",
      [usuarioId, getFechaHoraBolivia().hoyStr],
    );
    return fila !== undefined && faseDe(fila.dias) === "lectura";
  }

  async cuenta(usuarioId: string): Promise<CuentaSuscripcion> {
    const [cuenta] = await this.cuentas(getFechaHoraBolivia().hoyStr, usuarioId);
    if (!cuenta) throw new NotFoundException("La cuenta no existe");
    return cuenta;
  }

  private async cuentas(hoy: string, usuarioId: string | null = null): Promise<CuentaSuscripcion[]> {
    const filas: FilaCuenta[] = await this.dataSource.query(
      `SELECT u.id AS "usuarioId", u.nombre_completo AS nombre, u.email, u.activo,
              p.id AS "planId", p.nombre AS "planNombre", p.precio_mensual::float8 AS "precioMensual", p.tokens_mes AS "tokensMes",
              s.en_prueba AS "enPrueba", ${dia("s.vence_el")} AS "venceEl", (s.vence_el - $1::date) AS "diasRestantes",
              ${dia("s.vence_el + $4::int")} AS "soloLecturaDesde",
              (SELECT COALESCE(sum(i.tokens_entrada + i.tokens_salida), 0)::int FROM ia_auditoria i
                WHERE i.usuario_id = u.id AND ${MES_DE_USO} = $2) AS "tokensUsados"
         FROM usuarios u
         LEFT JOIN suscripciones s ON s.usuario_id = u.id
         LEFT JOIN planes p ON p.id = s.plan_id
        WHERE u.rol = 'abogado' AND ($3::uuid IS NULL OR u.id = $3::uuid)
        ORDER BY s.vence_el NULLS FIRST, u.nombre_completo`,
      [hoy, hoy.slice(0, 7), usuarioId, DIAS_GRACIA + 1],
    );
    return filas.map((f) => ({
      usuarioId: f.usuarioId,
      nombre: f.nombre,
      email: f.email,
      activo: f.activo,
      plan: f.planId === null ? null : { id: f.planId, nombre: f.planNombre, precioMensual: f.precioMensual, tokensMes: f.tokensMes },
      enPrueba: f.enPrueba ?? false,
      venceEl: f.venceEl,
      diasRestantes: f.diasRestantes,
      estado: estadoDe(f.diasRestantes, f.enPrueba ?? false),
      fase: faseDe(f.diasRestantes),
      soloLecturaDesde: f.soloLecturaDesde,
      tokensUsados: f.tokensUsados,
    }));
  }

  /** Bloquea la cuenta durante la transacción: dos pagos a la vez se aplican uno detrás de otro. Devuelve el nombre. */
  private async bloquearCuenta(em: EntityManager, usuarioId: string): Promise<string> {
    const [u]: { nombre: string }[] = await em.query(
      "SELECT nombre_completo AS nombre FROM usuarios WHERE id = $1 AND rol = 'abogado' FOR UPDATE",
      [usuarioId],
    );
    if (!u) throw new NotFoundException("La cuenta no existe");
    return u.nombre;
  }

  private async leer(em: EntityManager, usuarioId: string): Promise<FilaSuscripcion | undefined> {
    const filas: FilaSuscripcion[] = await em.query(LEER_SUSCRIPCION, [usuarioId]);
    return filas[0];
  }

  /** El plan tiene que estar activo, salvo que sea el que la cuenta ya tiene. Devuelve su nombre. */
  private async asegurarPlan(em: EntityManager, planId: string, planActual?: string): Promise<string> {
    const [plan]: { nombre: string; activo: boolean }[] = await em.query("SELECT nombre, activo FROM planes WHERE id = $1", [planId]);
    if (!plan || (!plan.activo && planId !== planActual)) throw new BadRequestException("El plan no existe o ya no se ofrece");
    return plan.nombre;
  }

  private async guardar(em: EntityManager, usuarioId: string, s: FilaSuscripcion): Promise<void> {
    await em.query(
      `INSERT INTO suscripciones (usuario_id, plan_id, en_prueba, vence_el) VALUES ($1, $2, $3, $4)
       ON CONFLICT (usuario_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, en_prueba = EXCLUDED.en_prueba,
             vence_el = EXCLUDED.vence_el, updated_at = CURRENT_TIMESTAMP`,
      [usuarioId, s.planId, s.enPrueba, s.venceEl],
    );
  }
}
