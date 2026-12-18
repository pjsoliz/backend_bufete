import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { Caso } from "../../entities/caso.entity";
import { CitaVerificada, IaBorrador } from "../../entities/ia-borrador.entity";
import { IaFlujo } from "../../entities/ia-flujo.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { IaAuditoriaService } from "../ia/ia-auditoria.service";
import { leerConfigIa } from "../ia/ia-config";
import { ADVERTENCIA_DATOS_AJENOS } from "../ia/ia.service";
import {
  ContenidoBorrador,
  EvaluacionJuez,
  InformeContraparte,
  textoDeBorrador,
} from "../ia/redaccion-tipos";
import { rehidratar } from "../ia/rehidratar";
import { NormasService } from "../normas/normas.service";
import { asegurarCasoDeRedaccion } from "./acceso";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { construirDocx, construirDocxForense, MAX_CARACTERES_DOCX } from "./docx";
import {
  BorradorResumen,
  BorradorVersion,
  BorradorVista,
  EditarBorradorDto,
  AprobarBorradorDto,
} from "./dto/redaccion.dto";
import { riesgoDe } from "./redaccion.service";
import { verificarCitas } from "./verificador-citas";

export const ADVERTENCIA_CITAS =
  "Hay citas legales sin verificar o derogadas: confírmalas contra la norma oficial antes de usar el escrito";

export const ADVERTENCIA_ORIGEN_ANALISIS =
  "Orientación sugerida por el análisis automático del documento recibido: revísala";

const noVerificada = (c: CitaVerificada): boolean => c.estado !== "verificada";

/**
 * Borradores versionados. Lo que viene de la IA está anonimizado y se rehidrata aquí, solo al responder al abogado
 * del caso (o al admin), con los seudónimos enviados en el flujo. El texto editado por el abogado
 * (`contenidoEditado`) ya es real: solo se lee en este servicio, para mostrarlo y exportarlo. Ninguna ruta de IA lo
 * lee ni lo envía.
 */
@Injectable()
export class BorradoresService {
  private readonly logger = new Logger(BorradoresService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly anonimizacion: AnonimizacionService,
    private readonly auditoria: IaAuditoriaService,
    private readonly normas: NormasService,
    @InjectRepository(Caso) private readonly casos: Repository<Caso>,
    @InjectRepository(IaFlujo) private readonly flujos: Repository<IaFlujo>,
    @InjectRepository(IaBorrador) private readonly borradores: Repository<IaBorrador>,
  ) {}

  async listar(casoId: string, alcance: Alcance): Promise<BorradorResumen[]> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    const filas = await this.borradores.find({ where: { casoId }, order: { createdAt: "DESC", version: "DESC" } });
    const flujos = await this.flujosDe(casoId);
    return filas.map((b) => this.aResumen(b, flujos.get(b.flujoId)));
  }

  async obtener(casoId: string, id: string, alcance: Alcance, usuarioId: string): Promise<BorradorVista> {
    const { borrador, flujo } = await this.cargar(casoId, id, alcance);
    const vista = await this.aVista(borrador, flujo);
    await this.auditar(usuarioId, borrador, "ver_borrador");
    return vista;
  }

  /** Crea una versión nueva con el texto del abogado (la versión editada no se modifica). 409 si ya no es editable. */
  async editar(
    casoId: string,
    id: string,
    dto: EditarBorradorDto,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<BorradorVista> {
    const { borrador, flujo } = await this.cargar(casoId, id, alcance);
    this.comprobarEditable(borrador, flujo);
    // Las citas se verifican sobre el texto editado: es lo que el abogado va a usar.
    const citas = await verificarCitas(this.normas, [], dto.contenidoEditado);
    const nueva = await this.dataSource.transaction(async (em) => {
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_borradores:${flujo.id}`]);
      const actual = await em.findOne(IaBorrador, { where: { id: borrador.id } });
      if (!actual || actual.estado !== "borrador") throw new ConflictException(this.mensajeNoEditable());
      const filas: { version: number }[] = await em.query(
        "SELECT COALESCE(MAX(version), 0) + 1 AS version FROM ia_borradores WHERE flujo_id = $1",
        [flujo.id],
      );
      return em.save(
        em.create(IaBorrador, {
          casoId,
          flujoId: flujo.id,
          version: Number(filas[0].version),
          contenidoAnonimo: actual.contenidoAnonimo,
          informeContraparte: actual.informeContraparte,
          evaluacionJuez: actual.evaluacionJuez,
          citas,
          contenidoEditado: dto.contenidoEditado,
          estado: "borrador",
          creadoPor: usuarioId,
        }),
      );
    });
    await this.auditar(usuarioId, nueva, "editar_borrador");
    return this.aVista(nueva, flujo);
  }

  async aprobar(
    casoId: string,
    id: string,
    dto: AprobarBorradorDto,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<BorradorVista> {
    const { borrador, flujo } = await this.cargar(casoId, id, alcance);
    this.comprobarEditable(borrador, flujo);
    const pendientes = borrador.citas.filter(noVerificada);
    if (pendientes.length > 0 && dto.aceptarCitasNoVerificadas !== true) {
      throw new ConflictException({
        statusCode: 409,
        error: "Conflict",
        message: "El borrador tiene citas sin verificar o derogadas: confírmalas con aceptarCitasNoVerificadas",
        codigo: "citas_no_verificadas",
        cantidad: pendientes.length,
      });
    }
    // Con el mismo candado del flujo que usa `editar`: una sola versión aprobada por flujo (también lo garantiza el
    // índice único parcial `ux_ia_borradores_aprobado_flujo`).
    await this.dataSource.transaction(async (em) => {
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_borradores:${flujo.id}`]);
      const actual = await em.findOne(IaBorrador, { where: { id } });
      const flujoActual = await em.findOne(IaFlujo, { where: { id: flujo.id } });
      if (!actual || !flujoActual) throw new NotFoundException("Borrador no encontrado");
      this.comprobarEditable(actual, flujoActual);
      if (await em.exists(IaBorrador, { where: { flujoId: flujo.id, estado: "aprobado" } })) {
        throw new ConflictException({
          statusCode: 409,
          error: "Conflict",
          message: "Este escrito ya tiene una versión aprobada: solo se aprueba una por flujo",
          codigo: "ya_hay_aprobada",
        });
      }
      await em.update(IaBorrador, { id }, { estado: "aprobado", aprobadoPor: usuarioId, aprobadoEn: new Date() });
    });
    await this.auditar(usuarioId, borrador, "aprobar_borrador");
    return this.aVista(await this.borradores.findOneOrFail({ where: { id } }), flujo);
  }

  async descartar(casoId: string, id: string, alcance: Alcance, usuarioId: string): Promise<BorradorVista> {
    const { borrador, flujo } = await this.cargar(casoId, id, alcance);
    this.comprobarEditable(borrador, flujo);
    const resultado = await this.borradores
      .createQueryBuilder()
      .update(IaBorrador)
      .set({ estado: "descartado" })
      .where("id = :id AND estado = 'borrador'", { id })
      .execute();
    if (!resultado.affected) throw new ConflictException(this.mensajeNoEditable());
    await this.auditar(usuarioId, borrador, "descartar_borrador");
    return this.aVista(await this.borradores.findOneOrFail({ where: { id } }), flujo);
  }

  /**
   * Word del borrador: el texto editado o, si no hay, el del Redactor rehidratado. Con `formato` `forense` sale con la
   * estructura de los juzgados (suma, destinatario, NUREJ, por tanto, otrosíes y firma); sin él o con `simple`, la salida
   * de siempre.
   */
  async docx(
    casoId: string,
    id: string,
    alcance: Alcance,
    usuarioId: string,
    formato: "simple" | "forense" = "simple",
  ): Promise<{ nombre: string; buffer: Buffer }> {
    const { borrador, flujo } = await this.cargar(casoId, id, alcance);
    const vista = await this.aVista(borrador, flujo);
    if (vista.texto.length > MAX_CARACTERES_DOCX) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: "Payload Too Large",
        message: `El borrador supera el máximo de ${MAX_CARACTERES_DOCX.toLocaleString("es-BO")} caracteres para exportarlo a Word`,
        codigo: "texto_demasiado_largo",
      });
    }
    await this.auditar(usuarioId, borrador, "descargar_docx");
    if (formato === "forense") {
      // Datos reales del caso (juzgado, NUREJ y abogado) solo para el Word que se entrega al abogado del caso.
      const caso = await this.casos.findOne({ where: { id: casoId }, relations: { abogado: true } });
      const buffer = construirDocxForense(vista.texto, {
        tipoEscrito: flujo.tipoEscrito,
        juzgado: caso?.juzgado ?? null,
        nurej: caso?.nurej ?? null,
        abogado: caso?.abogado?.nombre ?? null,
        fecha: getFechaHoraBolivia().hoyStr,
        suma: vista.contenido.suma ?? null,
        destinatario: vista.contenido.destinatario ?? null,
        otrosies: vista.contenido.otrosies ?? null,
      });
      return { nombre: `escrito-v${borrador.version}.docx`, buffer };
    }
    return { nombre: `borrador-v${borrador.version}.docx`, buffer: construirDocx(vista.texto) };
  }

  /* ------------------------------------------------------------------ */

  private mensajeNoEditable(): string {
    return "El borrador ya no admite cambios (está aprobado o descartado, o su flujo sigue en curso)";
  }

  /** Un borrador solo se edita, aprueba o descarta si es `borrador` y su flujo ya no está en curso. */
  private comprobarEditable(borrador: IaBorrador, flujo: IaFlujo): void {
    if (borrador.estado !== "borrador") throw new ConflictException(this.mensajeNoEditable());
    if (flujo.estado === "en_curso") {
      throw new HttpException(
        {
          statusCode: 409,
          error: "Conflict",
          message: "El borrador todavía se está corrigiendo: espera a que termine el flujo",
          codigo: "flujo_en_curso",
        },
        HttpStatus.CONFLICT,
      );
    }
  }

  private async cargar(
    casoId: string,
    id: string,
    alcance: Alcance,
  ): Promise<{ borrador: IaBorrador; flujo: IaFlujo }> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    const borrador = await this.borradores.findOne({ where: { id, casoId } });
    if (!borrador) throw new NotFoundException("Borrador no encontrado");
    const flujo = await this.flujos.findOne({ where: { id: borrador.flujoId } });
    if (!flujo) throw new NotFoundException("Borrador no encontrado");
    return { borrador, flujo };
  }

  private async flujosDe(casoId: string): Promise<Map<string, IaFlujo>> {
    const flujos = await this.flujos.find({ where: { casoId } });
    return new Map(flujos.map((f) => [f.id, f]));
  }

  private aResumen(b: IaBorrador, flujo: IaFlujo | undefined): BorradorResumen {
    return {
      id: b.id,
      flujoId: b.flujoId,
      version: b.version,
      estado: b.estado,
      tipoEscrito: flujo?.tipoEscrito ?? "otro",
      riesgo: riesgoDe(b.evaluacionJuez),
      editado: b.contenidoEditado !== null,
      citasNoVerificadas: b.citas.filter(noVerificada).length,
      createdAt: b.createdAt,
      aprobadoEn: b.aprobadoEn,
    };
  }

  /** Rehidrata en el servidor (solo los seudónimos enviados en el flujo) y arma la respuesta para el abogado. */
  private async aVista(b: IaBorrador, flujo: IaFlujo): Promise<BorradorVista> {
    const inverso = await this.anonimizacion.mapaInverso(b.casoId);
    const enviados = new Set(flujo.seudonimosEnviados ?? []);
    const contenido = rehidratar(b.contenidoAnonimo, inverso, enviados);
    const informe = b.informeContraparte == null ? null : rehidratar(b.informeContraparte, inverso, enviados);
    const evaluacion = b.evaluacionJuez == null ? null : rehidratar(b.evaluacionJuez, inverso, enviados);
    const contenidoReal = contenido.valor as ContenidoBorrador;
    const advertencias: string[] = [];
    if (contenido.inventados || informe?.inventados || evaluacion?.inventados) {
      advertencias.push(ADVERTENCIA_DATOS_AJENOS);
    }
    if (b.citas.some(noVerificada)) advertencias.push(ADVERTENCIA_CITAS);
    // Flujo encadenado desde un análisis: sus sugerencias salieron de un documento de la otra parte, sin revisión previa.
    const origen: unknown[] = await this.dataSource.query("SELECT 1 FROM ia_analisis WHERE flujo_id = $1 LIMIT 1", [flujo.id]);
    if (origen.length > 0) advertencias.push(ADVERTENCIA_ORIGEN_ANALISIS);
    const versiones = await this.borradores.find({ where: { flujoId: b.flujoId }, order: { version: "ASC" } });
    return {
      ...this.aResumen(b, flujo),
      casoId: b.casoId,
      contenido: contenidoReal,
      texto: b.contenidoEditado ?? textoDeBorrador(contenidoReal),
      informeContraparte: informe ? (informe.valor as InformeContraparte) : null,
      evaluacionJuez: evaluacion ? (evaluacion.valor as EvaluacionJuez) : null,
      citas: b.citas,
      advertencias,
      versiones: versiones.map(
        (v): BorradorVersion => ({
          id: v.id,
          version: v.version,
          estado: v.estado,
          riesgo: riesgoDe(v.evaluacionJuez),
          editado: v.contenidoEditado !== null,
          createdAt: v.createdAt,
        }),
      ),
      updatedAt: b.updatedAt,
    };
  }

  /** Auditoría sin contenido: acción, usuario, caso y el id del borrador. */
  private async auditar(usuarioId: string, b: IaBorrador, accion: string): Promise<void> {
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId,
      casoId: b.casoId,
      agente: "redactor",
      proveedor: leerConfigIa(this.config).proveedor,
      referenciaId: b.id,
      resultado: accion,
    });
  }
}
