import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { esEntornoDePruebas } from "../../config/throttle.config";

const URL_BREVO = "https://api.brevo.com/v3/smtp/email";
const TIEMPO_MAX_MS = 10_000;

export interface Destinatario {
  nombreCompleto: string;
  email: string;
}

/**
 * Correos de la cuenta (enlaces y avisos de seguridad) por la API HTTPS de Brevo: hay alojamientos que bloquean SMTP.
 * Van en texto simple a propósito: en HTML el proveedor reescribe los enlaces para contar clics y vería el token.
 * Nunca llevan datos de clientes ni de casos.
 */
@Injectable()
export class CorreoService {
  private readonly logger = new Logger(CorreoService.name);

  constructor(private readonly config: ConfigService) {}

  /** Sin clave, el sistema funciona como siempre: el administrador entrega los enlaces a mano. */
  get activo(): boolean {
    return !!this.config.get<string>("BREVO_API_KEY");
  }

  async enviarEnlace(para: Destinatario, token: string, motivo: "alta" | "recuperar", validez: string): Promise<void> {
    const web = String(this.config.get<string>("WEB_URL")).replace(/\/+$/, "");
    const alta = motivo === "alta";
    await this.enviar(para, alta ? "Crea tu contraseña" : "Recupera tu contraseña", [
      alta ? "Abre este enlace para crear tu contraseña:" : "Recibimos una solicitud para cambiar tu contraseña. Abre este enlace para crear otra:",
      `${web}/auth/acceso#${token}`,
      `Vale una sola vez, durante ${validez}. No lo reenvíes: quien lo abra puede elegir la contraseña.`,
      ...(alta ? [] : ["Si no lo pediste, ignora este mensaje: tu contraseña no cambia."]),
    ]);
  }

  /** Aviso de seguridad: si falla, no debe estropear la operación que ya se hizo. */
  async avisar(para: Destinatario, asunto: string, texto: string): Promise<void> {
    if (!this.activo) return;
    await this.enviar(para, asunto, [texto, "Si no fuiste tú, escribe enseguida al administrador de la plataforma."]).catch(() => undefined);
  }

  /** Lanza si el servicio no lo acepta. */
  async enviar(para: Destinatario, asunto: string, parrafos: string[]): Promise<void> {
    const respuesta = await fetch(this.direccion(), {
      method: "POST",
      headers: { "api-key": this.config.get<string>("BREVO_API_KEY"), "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "Genesis Integrales", email: this.config.get<string>("CORREO_REMITENTE") },
        to: [{ email: para.email, name: para.nombreCompleto }],
        subject: `${asunto} · Genesis Integrales`,
        textContent: [`Hola, ${para.nombreCompleto}:`, ...parrafos, "Genesis Integrales"].join("\n\n"),
      }),
      signal: AbortSignal.timeout(TIEMPO_MAX_MS),
    }).catch((e: Error) => {
      this.logger.error(`No se pudo contactar con el servicio de correo (${e.name})`);
      throw e;
    });
    if (!respuesta.ok) {
      // Sin el cuerpo: podría repetir la dirección o el contenido.
      this.logger.error(`El servicio de correo rechazó un envío (${respuesta.status})`);
      throw new Error("correo_rechazado");
    }
  }

  /** `BREVO_URL` solo sirve a las pruebas: fuera de ellas los enlaces no pueden desviarse a otro servidor. */
  private direccion(): string {
    const prueba = this.config.get<string>("BREVO_URL");
    return prueba && esEntornoDePruebas(this.config.get("NODE_ENV")) ? prueba : URL_BREVO;
  }
}
