import { timingSafeEqual } from "node:crypto";
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, In, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { Caso } from "../../entities/caso.entity";
import { IaBorrador } from "../../entities/ia-borrador.entity";
import { IaFlujo } from "../../entities/ia-flujo.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { DocumentosService } from "../documentos/documentos.service";
import { etiquetaVersion } from "../ia/agentes";
import { escenarioDeCabecera } from "../ia/escenario";
import { GuardiaBloqueoError, GuardiaEnvioService } from "../ia/guardia-envio.service";
import { IaAuditoriaService } from "../ia/ia-auditoria.service";
import { leerConfigIa, MAX_CARACTERES_TAREA } from "../ia/ia-config";
import { excepcionDeGuardia } from "../ia/ia.service";
import { ContextoFlujo, MAX_VUELTAS } from "../ia/redaccion-tipos";
import { seudonimosEn } from "../ia/rehidratar";
import { sinCitasEnTexto } from "../normas/citas-en-texto";
import { NormasService } from "../normas/normas.service";
import { coincide } from "../normas/verificar-cita";
import { asegurarCasoDeRedaccion } from "./acceso";
import { recuperarArticulos } from "./articulos";
import {
  CrearFlujoDto,
  FlujoDetalleVista,
  FlujoVista,
  InstruccionesPrevisualizadas,
  PrevisualizarInstruccionesDto,
} from "./dto/redaccion.dto";

/** Flujos `en_curso` por caso y por usuario. */
export const MAX_FLUJOS_POR_CASO = 1;
/** Flujos que lista `GET /redaccion`. */
const MAX_LISTADO = 50;

function demasiados(codigo: string, message: string): HttpException {
  return new HttpException(
    { statusCode: 429, error: "Too Many Requests", message, codigo },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/** Un flujo ya validado (guardia, instrucciones, tamaño y artículos) y listo para insertarse. */
export interface FlujoPreparado {
  casoId: string;
  tipoEscrito: CrearFlujoDto["tipoEscrito"];
  documentoIds: string[];
  instrucciones: string | null;
  /** Sugerencias del análisis automático (solo flujos encadenados desde un análisis); si no, null. */
  analisis: string | null;
  contexto: ContextoFlujo;
  enviados: string[];
  usuarioId: string;
  escenario: string | null;
  proveedor: string;
}

@Injectable()
export class RedaccionService {
  private readonly logger = new Logger(RedaccionService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly documentos: DocumentosService,
    private readonly anonimizacion: AnonimizacionService,
    private readonly guardia: GuardiaEnvioService,
    private readonly auditoria: IaAuditoriaService,
    private readonly normas: NormasService,
    @InjectRepository(Caso) private readonly casos: Repository<Caso>,
    @InjectRepository(IaFlujo) private readonly flujos: Repository<IaFlujo>,
    @InjectRepository(IaTarea) private readonly tareas: Repository<IaTarea>,
    @InjectRepository(IaBorrador) private readonly borradores: Repository<IaBorrador>,
  ) {}

  /** Crea el flujo y encola el Redactor. 422 de la guardia o de las instrucciones, 429 de los límites. */
  async crear(
    casoId: string,
    dto: CrearFlujoDto,
    alcance: Alcance,
    usuarioId: string,
    cabeceraEscenario?: string | string[],
  ): Promise<FlujoVista> {
    const escenario = escenarioDeCabecera(this.config, cabeceraEscenario);
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    for (const id of dto.documentoIds) await this.documentos.asegurarDocumento(casoId, id, alcance);
    const proveedor = leerConfigIa(this.config).proveedor;
    const auditarBloqueo = (codigo: string): Promise<void> =>
      this.auditoria.registrar({
        tareaId: null,
        usuarioId,
        casoId,
        agente: "redactor",
        proveedor,
        promptVersion: etiquetaVersion("redactor"),
        resultado: codigo,
      });

    // Guardia síncrona por los documentos (responde 422 antes de crear nada); la cola la repite en cada paso.
    const textos: string[] = [];
    try {
      await this.guardia.asegurarConsentimiento(casoId);
    } catch (error) {
      if (!(error instanceof GuardiaBloqueoError)) throw error;
      await auditarBloqueo(error.codigo);
      throw excepcionDeGuardia(error);
    }
    for (const id of dto.documentoIds) {
      try {
        textos.push(await this.guardia.verificar(casoId, id));
      } catch (error) {
        if (error instanceof GuardiaBloqueoError) {
          await auditarBloqueo(error.codigo);
          throw excepcionDeGuardia(error);
        }
        throw error;
      }
    }

    // Instrucciones: se anonimizan con el motor y el mapa del caso (sin escribir nada) y pasan el escáner. Solo se
    // guarda la versión anónima. Un dato que no está en los documentos del caso recibe un seudónimo desconocido y se
    // rechaza como riesgo residual.
    let instrucciones: string | null = null;
    const original = dto.instrucciones?.trim();
    if (original) {
      const anonimas = await this.anonimizacion.anonimizarTextoLibre(casoId, original);
      const riesgos = await this.anonimizacion.riesgosDelTexto(casoId, anonimas);
      if (riesgos.length > 0) {
        await auditarBloqueo("riesgo_residual");
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: "Unprocessable Entity",
          message:
            "Las instrucciones aún parecen contener datos personales o nombres que no están en los documentos del caso: descríbelos sin nombres propios",
          codigo: "riesgo_residual",
          campo: "instrucciones",
          riesgos,
        });
      }
      // El abogado debe haber revisado ESTE texto anónimo (vista previa): si cambió, se vuelve a pedir.
      const esperada = this.anonimizacion.huellaDeTextoAnonimo(casoId, anonimas);
      if (!dto.instruccionesHuella || !mismaHuella(esperada, dto.instruccionesHuella)) {
        throw new ConflictException({
          statusCode: 409,
          error: "Conflict",
          message: "Las instrucciones anonimizadas cambiaron desde que las revisaste: revísalas de nuevo",
          codigo: "instrucciones_cambiaron",
        });
      }
      instrucciones = anonimas;
    }

    const preparado = await this.prepararContexto({
      casoId,
      tipoEscrito: dto.tipoEscrito,
      documentoIds: dto.documentoIds,
      textos,
      instrucciones,
      analisis: null,
      usuarioId,
      escenario,
      proveedor,
    });
    const flujo = await this.dataSource.transaction((em) => this.insertarFlujo(em, preparado));
    await this.auditarFlujoCreado(flujo, usuarioId, proveedor);
    const fila = await this.flujos.findOneOrFail({ where: { id: flujo.id } });
    return (await this.aVistas([fila]))[0];
  }

  /**
   * Prepara un flujo encadenado desde un análisis: las sugerencias (puntos clave del analista, salida anónima de la IA)
   * NO son instrucciones del abogado; viajan en su propio bloque de datos `analisis` y `instrucciones` queda en null.
   * Pasan la guardia de los documentos y el escáner de riesgo residual (sin tocar las citas de normas del corpus).
   * 422 de la guardia o del texto de las sugerencias.
   * No escribe nada: el llamador lo inserta con `insertarFlujo` dentro de su propia transacción.
   */
  async prepararFlujoDelServidor(p: {
    casoId: string;
    tipoEscrito: CrearFlujoDto["tipoEscrito"];
    documentoIds: string[];
    analisisAnonimo: string | null;
    usuarioId: string;
    escenario: string | null;
  }): Promise<FlujoPreparado> {
    const proveedor = leerConfigIa(this.config).proveedor;
    const textos: string[] = [];
    for (const id of p.documentoIds) {
      try {
        textos.push(await this.guardia.verificar(p.casoId, id));
      } catch (error) {
        if (error instanceof GuardiaBloqueoError) throw excepcionDeGuardia(error);
        throw error;
      }
    }
    const analisis = p.analisisAnonimo?.trim() ? p.analisisAnonimo.trim() : null;
    if (analisis) {
      const delCorpus = await this.normas.normas();
      const escaneable = sinCitasEnTexto(analisis, (c) => delCorpus.some((n) => coincide(n.nombre, c.norma)));
      const riesgos = await this.anonimizacion.riesgosDelTexto(p.casoId, escaneable);
      if (riesgos.length > 0) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: "Unprocessable Entity",
          message: "Las sugerencias generadas aún parecen contener datos personales",
          codigo: "riesgo_residual",
          campo: "analisis",
          riesgos,
        });
      }
    }
    return this.prepararContexto({ ...p, textos, instrucciones: null, analisis, proveedor });
  }

  /** Tamaño, artículos del corpus y contexto del primer paso (el Redactor). No escribe nada. */
  private async prepararContexto(p: {
    casoId: string;
    tipoEscrito: CrearFlujoDto["tipoEscrito"];
    documentoIds: string[];
    textos: string[];
    instrucciones: string | null;
    analisis: string | null;
    usuarioId: string;
    escenario: string | null;
    proveedor: string;
  }): Promise<FlujoPreparado> {
    const caracteres =
      p.textos.reduce((s, t) => s + t.length, 0) + (p.instrucciones?.length ?? 0) + (p.analisis?.length ?? 0);
    if (caracteres > MAX_CARACTERES_TAREA) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: "Payload Too Large",
        message: `El texto a enviar supera el máximo de ${MAX_CARACTERES_TAREA.toLocaleString("es-BO")} caracteres por tarea`,
        codigo: "texto_demasiado_largo",
      });
    }
    const articulos = await recuperarArticulos(this.normas, p.tipoEscrito, p.textos);
    const enviados = [
      ...new Set([...p.textos.flatMap(seudonimosEn), ...(p.instrucciones ? seudonimosEn(p.instrucciones) : [])]),
    ];
    const contexto: ContextoFlujo = {
      tipoEscrito: p.tipoEscrito,
      instrucciones: p.instrucciones,
      articulos,
      borrador: null,
      informe: null,
      evaluacion: null,
      ...(p.analisis ? { analisis: p.analisis } : {}),
    };
    return {
      casoId: p.casoId,
      tipoEscrito: p.tipoEscrito,
      documentoIds: p.documentoIds,
      instrucciones: p.instrucciones,
      analisis: p.analisis,
      contexto,
      enviados,
      usuarioId: p.usuarioId,
      escenario: p.escenario,
      proveedor: p.proveedor,
    };
  }

  /**
   * Inserta el flujo y su primera tarea con los candados y límites (429), dentro de la transacción `em` del llamador:
   * dos peticiones simultáneas no se cuelan. Lanza 429 `flujo_en_curso` o `demasiados_flujos`.
   */
  async insertarFlujo(em: EntityManager, p: FlujoPreparado): Promise<IaFlujo> {
    const { casoId, usuarioId } = p;
    // Candados por caso y por usuario (siempre en este orden): dos peticiones simultáneas no se cuelan.
    await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_flujos_caso:${casoId}`]);
    await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_flujos_usuario:${usuarioId}`]);
    if ((await em.count(IaFlujo, { where: { casoId, estado: "en_curso" } })) >= MAX_FLUJOS_POR_CASO) {
      throw demasiados("flujo_en_curso", "Este caso ya tiene un borrador en redacción: espera a que termine");
    }
    const maximo = leerConfigIa(this.config).tareasPorUsuario;
    if ((await em.count(IaFlujo, { where: { creadoPorUsuarioId: usuarioId, estado: "en_curso" } })) >= maximo) {
      throw demasiados(
        "demasiados_flujos",
        `Ya tienes ${maximo} borradores en redacción: espera a que termine alguno`,
      );
    }
    const nuevo = await em.save(
      em.create(IaFlujo, {
        casoId,
        tipoEscrito: p.tipoEscrito,
        documentoIds: p.documentoIds,
        instruccionesAnonimas: p.instrucciones,
        estado: "en_curso",
        vuelta: 0,
        pasoActual: "redactor",
        tareaActualId: null,
        borradorId: null,
        errorCodigo: null,
        seudonimosEnviados: p.enviados,
        escenario: p.escenario,
        creadoPorUsuarioId: usuarioId,
      }),
    );
    const tarea = await em.save(
      em.create(IaTarea, {
        casoId,
        agente: "redactor",
        documentoIds: p.documentoIds,
        estado: "en_cola",
        promptVersion: etiquetaVersion("redactor"),
        resultado: null,
        errorCodigo: null,
        intentos: 0,
        escenario: p.escenario,
        seudonimosEnviados: [],
        creadoPorUsuarioId: usuarioId,
        flujoId: nuevo.id,
        flujoVuelta: 0,
        contexto: p.contexto,
      }),
    );
    await em.update(IaFlujo, { id: nuevo.id }, { tareaActualId: tarea.id });
    nuevo.tareaActualId = tarea.id;
    return nuevo;
  }

  /** Auditoría de `crear_flujo` (sin contenido). Se llama después de confirmar la transacción. */
  async auditarFlujoCreado(flujo: IaFlujo, usuarioId: string, proveedor: string): Promise<void> {
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId,
      casoId: flujo.casoId,
      agente: "redactor",
      proveedor,
      promptVersion: etiquetaVersion("redactor"),
      referenciaId: flujo.id,
      resultado: "crear_flujo",
    });
    this.logger.log(`Flujo de redacción ${flujo.id} creado para el caso ${flujo.casoId}`);
  }

  /** Instrucciones anonimizadas con sus riesgos y su huella, para que el abogado las revise. No guarda nada. */
  async previsualizarInstrucciones(
    casoId: string,
    dto: PrevisualizarInstruccionesDto,
    alcance: Alcance,
  ): Promise<InstruccionesPrevisualizadas> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    const textoAnonimo = await this.anonimizacion.anonimizarTextoLibre(casoId, dto.instrucciones.trim());
    const riesgos = await this.anonimizacion.riesgosDelTexto(casoId, textoAnonimo);
    return { textoAnonimo, riesgos, huella: this.anonimizacion.huellaDeTextoAnonimo(casoId, textoAnonimo) };
  }

  async listar(casoId: string, alcance: Alcance): Promise<FlujoVista[]> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    const filas = await this.flujos.find({ where: { casoId }, order: { createdAt: "DESC" }, take: MAX_LISTADO });
    return this.aVistas(filas);
  }

  async obtener(casoId: string, flujoId: string, alcance: Alcance): Promise<FlujoDetalleVista> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    const flujo = await this.flujos.findOne({ where: { id: flujoId, casoId } });
    if (!flujo) throw new NotFoundException("Flujo no encontrado");
    const [vista] = await this.aVistas([flujo]);
    const versiones = await this.borradores.find({ where: { flujoId }, order: { version: "ASC" } });
    return {
      ...vista,
      borradores: versiones.map((b) => ({
        id: b.id,
        version: b.version,
        estado: b.estado,
        riesgo: riesgoDe(b.evaluacionJuez),
      })),
    };
  }

  private async aVistas(filas: IaFlujo[]): Promise<FlujoVista[]> {
    const ids = filas.map((f) => f.tareaActualId).filter((x): x is string => !!x);
    const tareas = ids.length > 0 ? await this.tareas.find({ where: { id: In(ids) }, select: { id: true, estado: true } }) : [];
    const estados = new Map(tareas.map((t) => [t.id, t.estado]));
    return filas.map((f) => ({
      id: f.id,
      casoId: f.casoId,
      tipoEscrito: f.tipoEscrito,
      documentoIds: f.documentoIds,
      estado: f.estado,
      vuelta: f.vuelta,
      maxVueltas: MAX_VUELTAS,
      pasoActual: f.pasoActual,
      tareaEstado: f.tareaActualId ? (estados.get(f.tareaActualId) ?? null) : null,
      errorCodigo: f.errorCodigo,
      borradorId: f.borradorId,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
    }));
  }
}

/** Comparación de huellas en tiempo constante (ambas son hexadecimales de 64 caracteres). */
function mismaHuella(esperada: string, recibida: string): boolean {
  const a = Buffer.from(esperada, "hex");
  const b = Buffer.from(recibida, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Riesgo cualitativo de una evaluación del juez guardada. */
export function riesgoDe(evaluacion: unknown): string | null {
  if (evaluacion && typeof evaluacion === "object" && "riesgo" in evaluacion) {
    const r = (evaluacion as { riesgo: unknown }).riesgo;
    return typeof r === "string" ? r : null;
  }
  return null;
}
