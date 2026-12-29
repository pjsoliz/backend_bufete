import { stat } from "node:fs/promises";
import { Injectable, PayloadTooLargeException } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { ZipFile } from "yazl";
import { AuthUser } from "../../auth/auth.types";
import { Alcance } from "../../common/utils/alcance";
import { IaConversacion } from "../../entities/ia-conversacion.entity";
import { AgenteVistasService } from "../agente/agente-vistas.service";
import { MensajeVista } from "../agente/dto/agente.dto";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { DocumentosService } from "../documentos/documentos.service";
import { BorradoresService } from "../redaccion/borradores.service";
import { COLUMNAS, CONSULTAS, Tabla } from "./consultas-exportacion";
import { aCsv, Fila } from "./csv";
import { RecuentoDatos } from "./mi-cuenta.types";

type Datos = Record<Tabla, Fila[]>;

const TABLAS = Object.keys(CONSULTAS) as Tabla[];

/** Nombre válido en Windows y sin rutas: lo que no sirve pasa a guion bajo. */
export function nombreDeArchivo(texto: string, maximo = 80): string {
  const limpio = texto.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim().slice(0, maximo).replace(/[. ]+$/, "");
  return limpio || "sin nombre";
}

/** Copia completa de los datos del abogado en un ZIP que se entiende sin el sistema: tablas, archivos, escritos y chats. */
@Injectable()
export class ExportacionService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly documentos: DocumentosService,
    private readonly borradores: BorradoresService,
    private readonly vistas: AgenteVistasService,
  ) {}

  /** Prepara el ZIP. Los documentos se leen del disco uno a uno mientras se envía, no se cargan en memoria. */
  async preparar(user: AuthUser, alcance: Alcance): Promise<{ zip: ZipFile; recuento: RecuentoDatos }> {
    const datos = await this.leer(alcance);
    const zip = new ZipFile();
    const usados = new Set<string>();
    const avisos: string[] = [];
    const nueva = (ruta: string): string => {
      const punto = ruta.lastIndexOf(".");
      let libre = ruta;
      for (let n = 2; usados.has(libre.toLowerCase()); n++) libre = `${ruta.slice(0, punto)} (${n})${ruta.slice(punto)}`;
      usados.add(libre.toLowerCase());
      return libre;
    };
    const texto = (ruta: string, contenido: string): void => zip.addBuffer(Buffer.from(contenido, "utf8"), nueva(ruta));

    for (const doc of datos.documentos) {
      const { ruta: clave } = doc;
      delete doc.ruta;
      const ruta = typeof clave === "string" ? this.documentos.rutaAbsoluta(clave) : null;
      const existe = ruta !== null && (await stat(ruta).then((s) => s.isFile(), () => false));
      if (!existe) {
        doc.archivo = null;
        avisos.push(`No se encontró el archivo «${String(doc.nombre)}» del caso ${String(doc.caso)}.`);
        continue;
      }
      const destino = nueva(`casos/${nombreDeArchivo(String(doc.caso))}/documentos/${nombreDeArchivo(String(doc.nombre), 150)}`);
      doc.archivo = destino;
      // Un PDF o un Word ya vienen comprimidos.
      zip.addFile(ruta, destino, { compress: false });
    }
    // Una admisión todavía no puede tener escritos.
    for (const caso of datos.casos.filter((k) => k.estado !== "admision")) await this.anadirEscritos(caso, alcance, user.id, zip, nueva, avisos);
    const conversaciones = await this.anadirConversaciones(alcance, datos, texto);
    for (const tabla of TABLAS) texto(`${tabla}.csv`, aCsv(datos[tabla], COLUMNAS[tabla]));
    texto("datos.json", JSON.stringify(datos, null, 2));
    texto("LEEME.txt", this.leeme(user, datos, conversaciones, avisos));
    zip.end();
    return {
      zip,
      recuento: {
        clientes: datos.clientes.length,
        casos: datos.casos.length,
        citas: datos.citas.length,
        documentos: datos.documentos.length,
        conversaciones,
      },
    };
  }

  /** Todas las tablas del mismo instante: una cita creada a mitad de la lectura no deja la copia incoherente. */
  private leer(alcance: Alcance): Promise<Datos> {
    return this.dataSource.transaction("REPEATABLE READ", async (em) => {
      const datos: Partial<Datos> = {};
      for (const tabla of TABLAS) datos[tabla] = await em.query(CONSULTAS[tabla], [alcance]);
      return datos as Datos;
    });
  }

  private async anadirEscritos(
    caso: Fila, alcance: Alcance, usuarioId: string, zip: ZipFile, nueva: (ruta: string) => string, avisos: string[],
  ): Promise<void> {
    const casoId = String(caso.id);
    const carpeta = `casos/${nombreDeArchivo(String(caso.codigo))}/escritos`;
    for (const b of await this.borradores.listar(casoId, alcance)) {
      if (b.estado === "descartado") continue;
      try {
        const { buffer } = await this.borradores.docx(casoId, b.id, alcance, usuarioId);
        zip.addBuffer(buffer, nueva(`${carpeta}/${b.tipoEscrito} v${b.version} (${b.estado}).docx`));
      } catch (error) {
        if (!(error instanceof PayloadTooLargeException)) throw error;
        avisos.push(`Un escrito del caso ${String(caso.codigo)} es demasiado largo para Word: descárgalo desde el caso.`);
      }
    }
  }

  private async anadirConversaciones(alcance: Alcance, datos: Datos, texto: (ruta: string, contenido: string) => void): Promise<number> {
    const codigos = new Map(datos.casos.map((k) => [k.id, String(k.codigo)]));
    const filas = await this.dataSource.getRepository(IaConversacion).find({ where: { abogadoId: alcance }, order: { createdAt: "ASC" } });
    for (const c of filas) {
      const { titulo, mensajes } = await this.vistas.aVistaConversacion(c, null);
      const codigo = c.casoId ? codigos.get(c.casoId) : undefined;
      const cabecera = [titulo, codigo ? `Caso ${codigo}` : "Sin caso", ""];
      texto(
        `conversaciones/${c.createdAt.toISOString().slice(0, 10)} ${nombreDeArchivo(titulo, 60)}.txt`,
        [...cabecera, ...mensajes.map((m) => this.lineaDeChat(m)).filter((l) => l !== "")].join("\r\n"),
      );
    }
    return filas.length;
  }

  private lineaDeChat(m: MensajeVista): string {
    const contenido = m.texto ?? m.respuesta?.texto;
    if (!contenido) return "";
    return `[${m.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC] ${m.rol === "abogado" ? "Tú" : "Agente"}:\r\n${contenido}\r\n`;
  }

  private leeme(user: AuthUser, datos: Datos, conversaciones: number, avisos: string[]): string {
    const { hoyStr, horaStr } = getFechaHoraBolivia();
    return [
      `Copia de los datos de ${user.nombreCompleto}`,
      `Generada el ${hoyStr} a las ${horaStr.slice(0, 5)} (hora de Bolivia).`,
      "",
      "Contiene datos personales de tus clientes: guárdala en un lugar seguro y no la envíes sin protegerla.",
      "",
      "Qué hay dentro:",
      `- clientes.csv (${datos.clientes.length}), casos.csv (${datos.casos.length}), citas.csv (${datos.citas.length}), actuaciones.csv (${datos.actuaciones.length}),`,
      `  bloqueos.csv (${datos.bloqueos.length}) y documentos.csv (${datos.documentos.length}): se abren con Excel.`,
      "- casos/<código>/documentos: los archivos que subiste, tal como los subiste.",
      "- casos/<código>/escritos: los escritos en Word, sin los descartados.",
      `- conversaciones (${conversaciones}): lo que hablaste con el agente.`,
      "- datos.json: las mismas tablas, para pasarlas a otro sistema.",
      "",
      "No incluye los informes de análisis y de revisión de la IA ni las versiones anonimizadas de los documentos.",
      ...(avisos.length > 0 ? ["", "Avisos:", ...avisos.map((a) => `- ${a}`)] : []),
      "",
    ].join("\r\n");
  }
}
