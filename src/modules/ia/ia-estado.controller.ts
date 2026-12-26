import { Controller, Get } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Roles } from "../../auth/decorators/auth.decorators";
import { leerConfigIa } from "./ia-config";

export interface EstadoIa {
  proveedor: "falso" | "gemini";
  /** Con Gemini gratuito el proveedor puede usar los datos: solo se admiten documentos ficticios. */
  soloDatosFicticios: boolean;
}

/** Estado de la IA para la interfaz (avisos de datos ficticios). No devuelve claves ni configuración sensible. */
@Controller("ia")
@Roles("admin", "abogado")
export class IaEstadoController {
  constructor(private readonly config: ConfigService) {}

  @Get("estado")
  estado(): EstadoIa {
    const { proveedor } = leerConfigIa(this.config);
    if (proveedor !== "gemini") return { proveedor: "falso", soloDatosFicticios: false };
    return {
      proveedor: "gemini",
      soloDatosFicticios: String(this.config.get("GEMINI_SOLO_DATOS_FICTICIOS")) === "true",
    };
  }
}
