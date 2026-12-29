import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { CorreoService } from "../correo/correo.service";
import { DIAS_GRACIA } from "./suscripciones.types";

const INTERVALO_MS = 60 * 60_000;
/** Hora de Bolivia: nadie recibe un aviso de madrugada. */
const DESDE_HORA = "08:00";
const HASTA_HORA = "20:00";
/** Pasada una semana en solo lectura ya no se avisa: evita escribir a cuentas abandonadas al activar el correo. */
const MAX_DIAS_EN_LECTURA = 7;

export type HitoAviso = "7" | "3" | "1" | "vencida" | "lectura";

interface CuentaPorAvisar {
  usuarioId: string;
  nombreCompleto: string;
  email: string;
  plan: string;
  enPrueba: boolean;
  venceEl: string;
  /** Fecha para mostrar (dd/mm/aaaa) del vencimiento y del primer día en solo lectura. */
  vence: string;
  lectura: string;
  dias: number;
}

/** El aviso que toca hoy; los anteriores que no salieron (servidor apagado) no se envían con retraso. */
export function hitoDe(dias: number): HitoAviso | null {
  if (dias > 7) return null;
  if (dias > 3) return "7";
  if (dias > 1) return "3";
  if (dias >= 0) return "1";
  if (dias >= -DIAS_GRACIA) return "vencida";
  return dias >= -DIAS_GRACIA - MAX_DIAS_EN_LECTURA ? "lectura" : null;
}

function textoDe(c: CuentaPorAvisar, hito: HitoAviso): { asunto: string; parrafos: string[] } {
  const que = c.enPrueba ? "Tu periodo de prueba" : `Tu suscripción (plan ${c.plan})`;
  const cuando = c.dias === 0 ? "vence hoy" : c.dias === 1 ? "vence mañana" : `vence en ${c.dias} días`;
  if (hito === "vencida") {
    return {
      asunto: "Tu suscripción venció",
      parrafos: [
        `${que} venció el ${c.vence}. La IA está en pausa; lo demás sigue funcionando.`,
        `Si no renuevas, el ${c.lectura} la cuenta pasará a solo lectura. No se borra nada.`,
      ],
    };
  }
  if (hito === "lectura") {
    return {
      asunto: "Tu cuenta está en solo lectura",
      parrafos: [
        `${que} venció el ${c.vence} y la cuenta está en solo lectura: puedes consultar y descargar tus datos, pero no cambiarlos.`,
        "Al renovar recuperas todo como estaba.",
      ],
    };
  }
  return { asunto: `${c.enPrueba ? "Tu periodo de prueba" : "Tu suscripción"} ${cuando}`, parrafos: [`${que} ${cuando} (${c.vence}). Renueva antes de esa fecha para no quedarte sin la IA.`] };
}

/** Avisa por correo a los 7, 3 y 1 días, al vencer y al pasar a solo lectura. Una vez cada aviso. */
@Injectable()
export class AvisosVencimientoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AvisosVencimientoService.name);
  private temporizador: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly correo: CorreoService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  onModuleInit(): void {
    if (!this.correo.activo) return;
    this.temporizador = setInterval(() => {
      const { hoyStr, horaStr } = getFechaHoraBolivia();
      if (horaStr < DESDE_HORA || horaStr >= HASTA_HORA) return;
      this.revisar(hoyStr).catch(() => this.logger.error("No se pudieron revisar los avisos de vencimiento"));
    }, INTERVALO_MS);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /** Envía los avisos que tocan el día `hoy` y devuelve cuántos salieron. */
  async revisar(hoy: string): Promise<number> {
    const cuentas: CuentaPorAvisar[] = await this.dataSource.query(
      `SELECT u.id AS "usuarioId", u.nombre_completo AS "nombreCompleto", u.email, p.nombre AS plan, s.en_prueba AS "enPrueba",
              to_char(s.vence_el, 'YYYY-MM-DD') AS "venceEl", to_char(s.vence_el, 'DD/MM/YYYY') AS vence,
              to_char(s.vence_el + $2::int, 'DD/MM/YYYY') AS lectura, s.vence_el - $1::date AS dias
         FROM suscripciones s JOIN usuarios u ON u.id = s.usuario_id JOIN planes p ON p.id = s.plan_id
        WHERE u.activo AND u.rol = 'abogado' AND s.vence_el - $1::date BETWEEN $3 AND 7`,
      [hoy, DIAS_GRACIA + 1, -DIAS_GRACIA - MAX_DIAS_EN_LECTURA],
    );
    let enviados = 0;
    for (const c of cuentas) if (await this.avisar(c)) enviados++;
    if (enviados > 0) this.logger.log(`${enviados} aviso(s) de vencimiento enviados`);
    return enviados;
  }

  private async avisar(c: CuentaPorAvisar): Promise<boolean> {
    const hito = hitoDe(c.dias);
    if (!hito) return false;
    // Se anota antes de enviar: dos procesos a la vez no mandan el mismo aviso. Si el envío falla, se borra y se reintenta.
    const nuevo: unknown[] = await this.dataSource.query(
      "INSERT INTO avisos_vencimiento (usuario_id, vence_el, hito) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING hito",
      [c.usuarioId, c.venceEl, hito],
    );
    if (nuevo.length === 0) return false;
    const { asunto, parrafos } = textoDe(c, hito);
    const contacto = this.config.get<string>("CONTACTO_SUSCRIPCIONES")?.trim();
    try {
      await this.correo.enviar(c, asunto, [...parrafos, contacto ? `Para renovar: ${contacto}` : "Para renovar, escribe al administrador de la plataforma."]);
      return true;
    } catch {
      await this.dataSource.query("DELETE FROM avisos_vencimiento WHERE usuario_id = $1 AND vence_el = $2 AND hito = $3", [c.usuarioId, c.venceEl, hito]);
      return false;
    }
  }
}
