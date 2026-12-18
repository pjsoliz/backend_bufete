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
import { DataSource, In, Repository } from "typeorm";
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
import { ArticuloRecuperado, ContextoFlujo, MAX_VUELTAS } from "../ia/redaccion-tipos";
import { seudonimosEn } from "../ia/rehidratar";
import { NormasService } from "../normas/normas.service";
import { asegurarCasoDeRedaccion } from "./acceso";
import { consultaDeArticulos, MAX_ARTICULOS, MAX_TEXTO_ARTICULO } from "./articulos";
import {
  CrearFlujoDto,
  FlujoDetalleVista,
  FlujoVista,
  InstruccionesPrevisualizadas,
  PrevisualizarInstruccionesDto,
} from "./dto/redaccion.dto";

/** Flujos `en_curso` por caso y por usuario. */
export const MAX_FLUJOS_POR_CASO = 1;
export const MAX_FLUJOS_POR_USUARIO = 2;
/** Flujos que lista `GET /redaccion`. */
const MAX_LISTADO = 50;

function demasiados(codigo: string, message: string): HttpException {
  return new HttpException(
    { statusCode: 429, error: "Too Many Requests", message, codigo },
    HttpStatus.TOO_MANY_REQUESTS,
  );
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

    const caracteres = textos.reduce((s, t) => s + t.length, 0) + (instrucciones?.length ?? 0);
    if (caracteres > MAX_CARACTERES_TAREA) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: "Payload Too Large",
        message: `El texto a enviar supera el máximo de ${MAX_CARACTERES_TAREA.toLocaleString("es-BO")} caracteres por tarea`,
        codigo: "texto_demasiado_largo",
      });
    }

    const articulos = await this.recuperarArticulos(dto.tipoEscrito, textos);
    const enviados = [...new Set([...textos.flatMap(seudonimosEn), ...(instrucciones ? seudonimosEn(instrucciones) : [])])];
    const contexto: ContextoFlujo = {
      tipoEscrito: dto.tipoEscrito,
      instrucciones,
      articulos,
      borrador: null,
      informe: null,
      evaluacion: null,
    };

    const flujo = await this.dataSource.transaction(async (em) => {
      // Candados por caso y por usuario (siempre en este orden): dos peticiones simultáneas no se cuelan.
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_flujos_caso:${casoId}`]);
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_flujos_usuario:${usuarioId}`]);
      if ((await em.count(IaFlujo, { where: { casoId, estado: "en_curso" } })) >= MAX_FLUJOS_POR_CASO) {
        throw demasiados("flujo_en_curso", "Este caso ya tiene un borrador en redacción: espera a que termine");
      }
      if (
        (await em.count(IaFlujo, { where: { creadoPorUsuarioId: usuarioId, estado: "en_curso" } })) >=
        MAX_FLUJOS_POR_USUARIO
      ) {
        throw demasiados(
          "demasiados_flujos",
          `Ya tienes ${MAX_FLUJOS_POR_USUARIO} borradores en redacción: espera a que termine alguno`,
        );
      }
      const nuevo = await em.save(
        em.create(IaFlujo, {
          casoId,
          tipoEscrito: dto.tipoEscrito,
          documentoIds: dto.documentoIds,
          instruccionesAnonimas: instrucciones,
          estado: "en_curso",
          vuelta: 0,
          pasoActual: "redactor",
          tareaActualId: null,
          borradorId: null,
          errorCodigo: null,
          seudonimosEnviados: enviados,
          escenario,
          creadoPorUsuarioId: usuarioId,
        }),
      );
      const tarea = await em.save(
        em.create(IaTarea, {
          casoId,
          agente: "redactor",
          documentoIds: dto.documentoIds,
          estado: "en_cola",
          promptVersion: etiquetaVersion("redactor"),
          resultado: null,
          errorCodigo: null,
          intentos: 0,
          escenario,
          seudonimosEnviados: [],
          creadoPorUsuarioId: usuarioId,
          flujoId: nuevo.id,
          flujoVuelta: 0,
          contexto,
        }),
      );
      await em.update(IaFlujo, { id: nuevo.id }, { tareaActualId: tarea.id });
      nuevo.tareaActualId = tarea.id;
      return nuevo;
    });
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId,
      casoId,
      agente: "redactor",
      proveedor,
      promptVersion: etiquetaVersion("redactor"),
      referenciaId: flujo.id,
      resultado: "crear_flujo",
    });
    this.logger.log(`Flujo de redacción ${flujo.id} creado para el caso ${casoId}`);
    const fila = await this.flujos.findOneOrFail({ where: { id: flujo.id } });
    return (await this.aVistas([fila]))[0];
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

  /** Artículos del corpus (públicos) para el Redactor: búsqueda con palabras del tipo de escrito y de los hechos anonimizados. */
  private async recuperarArticulos(tipo: CrearFlujoDto["tipoEscrito"], textos: string[]): Promise<ArticuloRecuperado[]> {
    const q = consultaDeArticulos(tipo, textos);
    if (!q) return [];
    const hallados = (await this.normas.buscar({ q })).slice(0, MAX_ARTICULOS);
    const completos = await this.normas.textosDeArticulos(hallados.map((h) => h.id));
    return completos.map((a) => ({ ...a, texto: a.texto.slice(0, MAX_TEXTO_ARTICULO) }));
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
