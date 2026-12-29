import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ConflictException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { DIAS_GRACIA, DIAS_PRUEBA } from "../suscripciones/suscripciones.types";
import { DATOS_LEGALES, DOCUMENTOS_LEGALES, DocumentoLegal, EstadoAceptacion, NombreDocumento } from "./legal.types";
import { leerTexto } from "./leer-texto";

const CARPETA = join(__dirname, "..", "..", "..", "legal");

/**
 * Términos y privacidad. Mientras no se defina LEGAL_VIGENTE_DESDE son un borrador: se pueden leer, pero no se pide
 * aceptarlos. Cambiar los textos, los datos o la fecha obliga a aceptarlos de nuevo.
 */
@Injectable()
export class LegalService {
  private readonly logger = new Logger(LegalService.name);
  private readonly vigenteDesde: string | null;
  private readonly documentos: Record<NombreDocumento, DocumentoLegal>;
  private readonly huella: string;

  constructor(
    config: ConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    this.vigenteDesde = config.get<string>("LEGAL_VIGENTE_DESDE") || null;
    const datos: Record<string, string> = { DIAS_PRUEBA: String(DIAS_PRUEBA), DIAS_GRACIA: String(DIAS_GRACIA) };
    for (const [nombre, descripcion] of Object.entries(DATOS_LEGALES)) datos[nombre] = config.get<string>(`LEGAL_${nombre}`)?.trim() || `[por completar: ${descripcion}]`;
    const leer = (nombre: NombreDocumento): string =>
      readFileSync(join(CARPETA, `${nombre}.md`), "utf8").replace(/\r\n/g, "\n").replace(/\{\{([A-Z_]+)\}\}/g, (marca, clave: string) => datos[clave] ?? marca);
    const textos = DOCUMENTOS_LEGALES.map((n) => [n, leer(n)] as const);
    this.huella = createHash("sha256").update(textos.map(([, t]) => t).join("\n\0\n")).digest("hex");
    this.documentos = Object.fromEntries(textos.map(([n, t]) => [n, { ...leerTexto(t), vigenteDesde: this.vigenteDesde }])) as Record<NombreDocumento, DocumentoLegal>;
    if (this.vigenteDesde && String(config.get("GEMINI_SOLO_DATOS_FICTICIOS")) === "true") {
      this.logger.warn("La política de privacidad vigente dice que la IA es de pago, pero GEMINI_SOLO_DATOS_FICTICIOS=true indica el nivel gratuito");
    }
  }

  documento(nombre: NombreDocumento): DocumentoLegal {
    return this.documentos[nombre];
  }

  async estado(usuarioId: string): Promise<EstadoAceptacion> {
    if (!this.vigenteDesde) return { pendiente: false, huella: null, vigenteDesde: null };
    const filas: unknown[] = await this.dataSource.query(
      "SELECT 1 FROM aceptaciones_legales WHERE usuario_id = $1 AND version = $2 AND huella = $3",
      [usuarioId, this.vigenteDesde, this.huella],
    );
    return { pendiente: filas.length === 0, huella: this.huella, vigenteDesde: this.vigenteDesde };
  }

  /** La huella demuestra que se acepta el texto que está publicado ahora y no uno que cambió mientras se leía. */
  async aceptar(usuarioId: string, huella: string): Promise<void> {
    if (!this.vigenteDesde || huella !== this.huella) {
      throw new ConflictException({ statusCode: 409, error: "Conflict", codigo: "textos_cambiados", message: "Los textos cambiaron. Recarga la página y léelos de nuevo." });
    }
    await this.dataSource.query("INSERT INTO aceptaciones_legales (usuario_id, version, huella) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [
      usuarioId,
      this.vigenteDesde,
      huella,
    ]);
    this.logger.log(`La cuenta ${usuarioId} aceptó los textos legales del ${this.vigenteDesde}`);
  }
}
