import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnprocessableEntityException,
  OnModuleInit,
} from "@nestjs/common";
import { createHmac } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";
import { revisionAutomaticaPermitida } from "../ia/ia-config";
import { Alcance } from "../../common/utils/alcance";
import { Abogado } from "../../entities/abogado.entity";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { Caso } from "../../entities/caso.entity";
import { CasoDocumento } from "../../entities/caso-documento.entity";
import { CasoSeudonimos } from "../../entities/caso-seudonimos.entity";
import { Usuario } from "../../entities/usuario.entity";
import { AuditoriaDocumentosService } from "../documentos/auditoria-documentos.service";
import { DocumentosService } from "../documentos/documentos.service";
import {
  AjustesDto,
  AnonimizacionDetalle,
  MAX_AJUSTES_POR_PETICION,
  RiesgoResidual,
} from "./dto/ajustes.dto";
import { cifrar, descifrar, leerClave } from "./cifrado";
import { clonarMapa, escanearRiesgoResidual, normalizarValor } from "./motor/motor";
import { DocumentoDemasiadoComplejoError, anonimizarAislado } from "./motor/ejecutar-aislado";
import { solapan } from "./motor/normalizar";
import { numeroBaseCI } from "./motor/detectores";
import { EXCLUIDOS } from "./motor/diccionarios";
import { RevisarDto } from "./dto/revisar.dto";
import {
  AjusteQuitar,
  Ajustes,
  EntradaMotor,
  MapaSeudonimos,
  SalidaMotor,
  esClaveDeEdad,
  prefijoClavesEdad,
  mapaVacio,
} from "./motor/tipos";

/** Tope de ajustes acumulados por documento. */
const MAX_AJUSTES_ACUMULADOS = 2000;
/** Largo máximo de un dato agregado a mano. */
const MAX_LARGO_DATO = 500;
/** PERSONA y MENOR agregados a mano: máximo de palabras y de caracteres. */
const MAX_PALABRAS_NOMBRE = 6;
const MAX_LARGO_NOMBRE = 80;
/** Tope de valores «no es dato» guardados en el mapa de un caso. */
const MAX_NO_ES_DATO = 5000;
/**
 * Prefijo de las claves de `noEsDato` que guardan un riesgo del escáner descartado por el abogado: `RIESGO|valor
 * normalizado`. El valor sale del TEXTO ANÓNIMO (no del original) y vive en el mapa cifrado del caso. El motor nunca
 * lo usa (sus categorías son otras); solo el escáner de riesgo residual.
 */
const PREFIJO_RIESGO = "RIESGO|";
/** Riesgos que el abogado puede descartar; el resto (correo, teléfono, dígitos, seudónimo desconocido) se anonimiza. */
const RIESGOS_DESCARTABLES = new Set(["NOMBRE_PROBABLE", "NOMBRE_DICCIONARIO"]);
/** Tope de caracteres de un documento que se anonimiza. */
export const MAX_CARACTERES_ANONIMIZAR = 1_000_000;
/** Intentos de guardar un cálculo hecho fuera de la transacción; el último calcula bajo el bloqueo. */
const MAX_INTENTOS = 3;

/**
 * Categorías del motor que, en una consulta SIN caso, cuentan como dato personal (las instituciones, los lugares, las
 * fechas y los montos solos no identifican a nadie y se admiten).
 */
const CATEGORIAS_PERSONALES = new Set<string>([
  "PERSONA",
  "MENOR",
  "CI",
  "NIT",
  "TELEFONO",
  "CORREO",
  "DIRECCION",
  "FECHA_NAC",
  "PLACA",
  "CAUSA",
  "MATRICULA",
  "CUENTA",
]);

const MENSAJE_COMPLEJO =
  "El documento es demasiado complejo para anonimizarlo automáticamente";

/** Lo que se leyó del caso antes de calcular. */
interface Lectura {
  /** Versión del mapa del caso al leer (1 si aún no existía la fila). */
  versionMapa: number;
  mapa: MapaSeudonimos;
  previa: Anonimizacion | null;
  nombres: string[];
  /** CI de los clientes del caso. */
  cis: string[];
}

interface Resultado {
  ajustes: Ajustes;
  salida: SalidaMotor;
}

/** El mapa ganó entradas o cambió «no es dato»: los otros documentos del caso quedan desactualizados. */
function mapaGano(antes: MapaSeudonimos, despues: MapaSeudonimos): boolean {
  const propia = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  if (Object.keys(despues.entradas).some((k) => !esClaveDeEdad(k) && !propia(antes.entradas, k))) return true;
  // Los riesgos descartados (`RIESGO|...`) no cambian ningún texto anónimo: no desactualizan otros documentos.
  const a = new Set(antes.noEsDato.filter((k) => !k.startsWith(PREFIJO_RIESGO)));
  const d = new Set(despues.noEsDato.filter((k) => !k.startsWith(PREFIJO_RIESGO)));
  return a.size !== d.size || [...d].some((x) => !a.has(x));
}

type Ids = { documentoId: string; casoId: string; usuarioId: string };

@Injectable()
export class AnonimizacionService implements OnModuleInit {
  private readonly logger = new Logger(AnonimizacionService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly documentos: DocumentosService,
    private readonly auditoria: AuditoriaDocumentosService,
    @InjectRepository(Anonimizacion)
    private readonly anonimizacionRepository: Repository<Anonimizacion>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
    @InjectRepository(Usuario)
    private readonly usuarioRepository: Repository<Usuario>,
  ) {}

  onModuleInit(): void {
    this.documentos.registrarAlEliminar((casoId, documentoId) => this.podarEdades(casoId, documentoId));
    this.documentos.registrarAlSubir((casoId, documentoId, usuarioId) =>
      this.anonimizarAlSubir(casoId, documentoId, usuarioId),
    );
  }

  /** Quita del mapa del caso las claves de edad del documento borrado (en una transacción, con el mapa bloqueado). */
  private async podarEdades(casoId: string, documentoId: string): Promise<void> {
    const clave = this.clave();
    const prefijo = prefijoClavesEdad(documentoId);
    await this.dataSource.transaction(async (em) => {
      const fila = await em.findOne(CasoSeudonimos, { where: { casoId }, lock: { mode: "pessimistic_write" } });
      if (!fila) return;
      const mapa = this.leerMapa(fila, clave);
      const sobran = Object.keys(mapa.entradas).filter((k) => k.startsWith(prefijo));
      if (sobran.length === 0) return;
      for (const k of sobran) delete mapa.entradas[k];
      await this.guardarMapa(em, fila, mapa, clave);
    });
  }

  /** Sin clave configurada las rutas de anonimización responden 503 y el resto del backend sigue funcionando. */
  private clave(): Buffer {
    const bruto = this.config.get<string>("ANONIMIZACION_CLAVE");
    if (!bruto || !bruto.trim()) {
      throw new ServiceUnavailableException("Falta configurar ANONIMIZACION_CLAVE");
    }
    const clave = leerClave(bruto);
    if (!clave) {
      throw new ServiceUnavailableException(
        "ANONIMIZACION_CLAVE no es válida (debe ser base64 de 32 bytes)",
      );
    }
    return clave;
  }

  async generar(
    casoId: string,
    documentoId: string,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<AnonimizacionDetalle> {
    const clave = this.clave();
    const doc = await this.documentos.buscarDocumento(casoId, documentoId, alcance);
    if (doc.estadoTexto !== "extraido" || !doc.textoExtraido) {
      throw new ConflictException("El documento no tiene texto extraído");
    }
    const texto = doc.textoExtraido;
    this.comprobarTamano(texto);

    await this.recalcular({
      casoId,
      documentoId,
      usuarioId,
      clave,
      accion: "anonimizar",
      calcular: async (l) => {
        const ajustes: Ajustes = l.previa?.ajustes
          ? (l.previa.ajustes as Ajustes)
          : { agregar: [], quitar: [] };
        const salida = await this.motor({
          texto,
          documentoId,
          nombresConocidos: l.nombres,
          cisConocidos: l.cis,
          mapa: l.mapa,
          ajustes,
        });
        return { ajustes, salida };
      },
    });
    this.logger.log(`Documento ${documentoId} anonimizado por el usuario ${usuarioId}`);
    return this.leer(casoId, documentoId);
  }

  /**
   * Anonimización automática al subir un documento (Fase 9): el mismo cálculo que `generar` y, si el escáner no deja
   * ningún riesgo residual y no hay un proveedor de IA real, queda REVISADO automáticamente (auditado como
   * `revision_automatica`). Con riesgos queda en borrador para que el abogado resuelva solo los puntos dudosos. El
   * llamador ya comprobó que el caso es del usuario. Cualquier cambio del documento o del mapa apaga la revisión
   * automática igual que una manual (`documento_desactualizado`).
   */
  async anonimizarAlSubir(casoId: string, documentoId: string, usuarioId: string): Promise<void> {
    const clave = this.clave();
    const detalle = await this.generar(casoId, documentoId, undefined, usuarioId);
    if (detalle.riesgos.length > 0) return;
    // Con un proveedor de IA real la guardia exige una revisión humana: queda «por revisar», con su botón.
    if (!revisionAutomaticaPermitida(this.config)) return;
    // Sin ninguna PERSONA detectada no hay evidencia de que el motor entendió el documento: lo revisa el abogado.
    if (!((detalle.cobertura.PERSONA ?? 0) > 0)) return;
    // Una admisión en curso aún no tiene mapa fiable del caso: también la revisa el abogado.
    const estadoCaso: { estado: string }[] = await this.dataSource.query("SELECT estado FROM casos WHERE id = $1", [casoId]);
    if (estadoCaso[0]?.estado === "admision") return;
    let marcado = false;
    await this.dataSource.transaction(async (em) => {
      await this.bloquearMapa(em, casoId, clave);
      const fila = await em.findOne(Anonimizacion, { where: { documentoId } });
      // Si algo cambió entre el cálculo y este momento, no se revisa solo: queda para el abogado.
      if (!fila || fila.version !== detalle.version || fila.estado !== "borrador") return;
      await em.update(Anonimizacion, fila.id, {
        estado: "revisado",
        revisadoPorUsuarioId: null,
        revisadoEn: new Date(),
        revisionAutomatica: true,
      });
      await this.auditoria.registrar("revision_automatica", { documentoId, casoId, usuarioId }, em, fila.version);
      marcado = true;
    });
    if (marcado) this.logger.log(`Documento ${documentoId} revisado automáticamente (sin riesgos residuales)`);
  }

  async obtener(
    casoId: string,
    documentoId: string,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<AnonimizacionDetalle> {
    this.clave();
    await this.documentos.asegurarDocumento(casoId, documentoId, alcance);
    await this.ponerAlDia(casoId, documentoId, alcance, usuarioId);
    const detalle = await this.leer(casoId, documentoId);
    await this.auditoria.registrar("ver_anonimizacion", { documentoId, casoId, usuarioId });
    return detalle;
  }

  async ajustar(
    casoId: string,
    documentoId: string,
    dto: AjustesDto,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<AnonimizacionDetalle> {
    const clave = this.clave();
    const agregar = dto.agregar ?? [];
    const quitar = dto.quitar ?? [];
    const descartar = dto.descartarRiesgos ?? [];
    if (agregar.length + quitar.length + descartar.length === 0) {
      throw new BadRequestException("No hay ajustes que aplicar");
    }
    if (agregar.length + quitar.length + descartar.length > MAX_AJUSTES_POR_PETICION) {
      throw new BadRequestException(
        `Máximo ${MAX_AJUSTES_POR_PETICION} ajustes por petición`,
      );
    }
    const doc = await this.documentos.buscarDocumento(casoId, documentoId, alcance);
    if (!(await this.anonimizacionRepository.exists({ where: { documentoId } }))) {
      throw new NotFoundException("La anonimización aún no se generó");
    }
    const texto = doc.textoExtraido ?? "";
    this.comprobarTamano(texto);
    for (const r of [...agregar, ...quitar]) {
      if (!Number.isInteger(r.inicio) || !Number.isInteger(r.fin) || r.inicio >= r.fin || r.fin > texto.length) {
        throw new BadRequestException("Hay un rango fuera del texto del documento");
      }
    }
    for (const a of agregar) this.validarAgregado(texto, a);
    // Riesgos que se descartan: posiciones sobre el texto ANONIMIZADO actual; el valor sale de ese texto (anónimo).
    const base = descartar.length > 0 ? await this.valoresARiesgoDescartar(casoId, documentoId, descartar) : null;

    await this.recalcular({
      casoId,
      documentoId,
      usuarioId,
      clave,
      accion: "ajustar",
      calcular: async (l) => {
        if (!l.previa) throw new NotFoundException("La anonimización aún no se generó");
        const plan = this.planificarAjustes(texto, l.previa, l.mapa, agregar, quitar);
        if (base) {
          // Si el texto anónimo cambió desde que se validaron las posiciones, no se adivina: se pide reintentar.
          if (l.previa.textoAnonimo !== base.textoAnonimo) {
            throw new ConflictException("El documento cambió desde que lo abriste; revísalo de nuevo");
          }
          for (const valor of base.valores) plan.noEsDato.add(PREFIJO_RIESGO + valor);
          if (plan.noEsDato.size > MAX_NO_ES_DATO) {
            throw new BadRequestException("Demasiados valores marcados como «no es dato» en este caso");
          }
        }
        const entrada = (): EntradaMotor => ({
          documentoId,
          texto,
          nombresConocidos: l.nombres,
          cisConocidos: l.cis,
          mapa: { ...plan.mapa, noEsDato: [...plan.noEsDato] },
          ajustes: plan.ajustes,
        });
        let salida = await this.motor(entrada());
        // Si, tras deshacer un agregado, el mapa del caso o la detección automática vuelven a marcar
        // exactamente ese rango, se oculta solo en este documento (sin tocar «no es dato» del caso).
        let ocultado = false;
        for (const q of plan.deshechos) {
          const sigue = salida.entidades.some((e) => e.inicio === q.inicio && e.fin === q.fin);
          if (sigue && !plan.ajustes.quitar.some((x) => x.inicio === q.inicio && x.fin === q.fin)) {
            plan.ajustes.quitar.push({ inicio: q.inicio, fin: q.fin });
            ocultado = true;
          }
        }
        if (ocultado) salida = await this.motor(entrada());
        return { ajustes: plan.ajustes, salida };
      },
    });
    this.logger.log(`Ajustes del documento ${documentoId} aplicados por el usuario ${usuarioId}`);
    return this.leer(casoId, documentoId);
  }

  /**
   * Valida los riesgos a descartar contra los riesgos ACTUALES del texto anónimo y devuelve su valor normalizado.
   * 400 si una posición no coincide exactamente con un riesgo actual o si el riesgo no es descartable.
   */
  private async valoresARiesgoDescartar(
    casoId: string,
    documentoId: string,
    descartar: { inicio: number; fin: number }[],
  ): Promise<{ textoAnonimo: string; valores: Set<string> }> {
    const fila = await this.anonimizacionRepository.findOne({ where: { documentoId } });
    if (!fila) throw new NotFoundException("La anonimización aún no se generó");
    const riesgos = await this.riesgosDelTexto(casoId, fila.textoAnonimo);
    const valores = new Set<string>();
    for (const d of descartar) {
      const riesgo = riesgos.find((r) => r.inicio === d.inicio && r.fin === d.fin);
      if (!riesgo) {
        throw new BadRequestException(
          "Solo se puede descartar un riesgo actual: el rango debe coincidir exactamente con uno de `riesgos`",
        );
      }
      if (!RIESGOS_DESCARTABLES.has(riesgo.categoria)) {
        throw new BadRequestException(
          "Este riesgo no se puede descartar: debe anonimizarse (solo se descartan NOMBRE_PROBABLE y NOMBRE_DICCIONARIO)",
        );
      }
      valores.add(normalizarValor(fila.textoAnonimo.slice(d.inicio, d.fin)));
    }
    return { textoAnonimo: fila.textoAnonimo, valores };
  }

  async revisar(
    casoId: string,
    documentoId: string,
    dto: RevisarDto,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<AnonimizacionDetalle> {
    const clave = this.clave();
    await this.documentos.asegurarDocumento(casoId, documentoId, alcance);
    if (await this.ponerAlDia(casoId, documentoId, alcance, usuarioId)) {
      throw new ConflictException("La anonimización se actualizó; comprueba el texto nuevo y confírmalo");
    }
    await this.dataSource.transaction(async (em) => {
      // Se serializa con ajustes y regeneraciones del mismo caso.
      await this.bloquearMapa(em, casoId, clave);
      const fila = await em.findOne(Anonimizacion, { where: { documentoId } });
      if (!fila) throw new NotFoundException("La anonimización aún no se generó");
      if (dto.version !== undefined && dto.version !== fila.version) {
        throw new ConflictException(
          "El documento cambió desde que lo abriste; revísalo de nuevo",
        );
      }
      await em.update(Anonimizacion, fila.id, {
        estado: "revisado",
        revisadoPorUsuarioId: usuarioId,
        revisadoEn: new Date(),
        revisionAutomatica: false,
      });
      await this.auditoria.registrar(
        "revisar",
        { documentoId, casoId, usuarioId },
        em,
        fila.version,
      );
    });
    this.logger.log(`Documento ${documentoId} marcado como revisado por el usuario ${usuarioId}`);
    return this.leer(casoId, documentoId);
  }

  /**
   * Si el texto guardado ya no es el que calcularía la guardia (cambió el mapa del caso o el motor), lo regenera y el
   * documento vuelve a borrador. Evita confirmar un texto que la guardia rechazaría siempre. Devuelve si lo regeneró.
   */
  private async ponerAlDia(casoId: string, documentoId: string, alcance: Alcance, usuarioId: string): Promise<boolean> {
    const fila = await this.anonimizacionRepository.findOne({ where: { documentoId } });
    if (!fila) return false;
    const actual = await this.calcularTextoActual(casoId, documentoId);
    if (actual === null || actual === fila.textoAnonimo) return false;
    await this.generar(casoId, documentoId, alcance, usuarioId);
    return true;
  }

  /**
   * Recalcula, SIN escribir nada, el texto anónimo actual del documento: mismo motor aislado que `generar`, con el
   * mapa actual del caso y los ajustes guardados. La guardia de envío lo compara con el texto revisado.
   * Devuelve `null` si el documento no existe en el caso o no tiene texto extraído.
   */
  async calcularTextoActual(casoId: string, documentoId: string): Promise<string | null> {
    const clave = this.clave();
    const doc = await this.dataSource.manager.findOne(CasoDocumento, {
      where: { id: documentoId, casoId },
    });
    if (!doc || doc.estadoTexto !== "extraido" || !doc.textoExtraido) return null;
    this.comprobarTamano(doc.textoExtraido);
    const previa = await this.dataSource.manager.findOne(Anonimizacion, { where: { documentoId } });
    const fila = await this.dataSource.manager.findOne(CasoSeudonimos, { where: { casoId } });
    const salida = await this.motor({
      texto: doc.textoExtraido,
      documentoId,
      nombresConocidos: await this.nombresConocidos(this.dataSource.manager, casoId),
      cisConocidos: await this.cisConocidos(this.dataSource.manager, casoId),
      mapa: fila ? this.leerMapa(fila, clave) : mapaVacio(),
      ajustes: previa?.ajustes ? (previa.ajustes as Ajustes) : { agregar: [], quitar: [] },
    });
    return salida.textoAnonimo;
  }

  /**
   * Anonimiza un texto libre (por ejemplo las instrucciones del abogado a un agente) con el mismo motor, el mapa
   * actual del caso y los nombres que el sistema ya conoce, SIN `documentoId`. NO escribe nada: ni el mapa ni
   * ninguna fila. Así un dato nuevo del texto (que no está en los documentos del caso) recibe un seudónimo que no
   * existe en el mapa y `riesgosDelTexto` lo marca como `SEUDONIMO_DESCONOCIDO`; el llamador debe rechazar el texto.
   * Evita invalidar los documentos ya revisados y que un seudónimo sin dueño se reutilice más tarde.
   */
  async anonimizarTextoLibre(casoId: string, texto: string): Promise<string> {
    const clave = this.clave();
    this.comprobarTamano(texto);
    const fila = await this.dataSource.manager.findOne(CasoSeudonimos, { where: { casoId } });
    const salida = await this.motor({
      texto,
      nombresConocidos: await this.nombresConocidos(this.dataSource.manager, casoId),
      cisConocidos: await this.cisConocidos(this.dataSource.manager, casoId),
      mapa: fila ? this.leerMapa(fila, clave) : mapaVacio(),
      ajustes: { agregar: [], quitar: [] },
    });
    return salida.textoAnonimo;
  }

  /**
   * Huella (HMAC-SHA256, hex) de un texto anónimo ligada a un caso. La clave se deriva de `ANONIMIZACION_CLAVE` (no hay
   * variable nueva): sirve para comprobar que el texto que el abogado revisó es el que se envía.
   */
  huellaDeTextoAnonimo(casoId: string, textoAnonimo: string): string {
    const derivada = createHmac("sha256", this.clave()).update("huella-texto-anonimo-v1").digest();
    return createHmac("sha256", derivada).update(`${casoId}\n${textoAnonimo}`).digest("hex");
  }

  /**
   * Seudónimo -> valor real, solo para rehidratar en el servidor la respuesta al dueño del caso (o al admin).
   * El mapa guarda los valores normalizados (minúsculas, sin tildes); donde el documento original tiene el
   * texto del dato se usa ese (con su escritura real). Nunca se devuelve ni se registra el mapa.
   */
  async mapaInverso(casoId: string): Promise<Map<string, string>> {
    const clave = this.clave();
    const inverso = new Map<string, string>();
    const fila = await this.dataSource.manager.findOne(CasoSeudonimos, { where: { casoId } });
    const normalizado = new Map<string, string>();
    if (fila) {
      const mapa = this.leerMapa(fila, clave);
      for (const [k, seudonimo] of Object.entries(mapa.entradas)) {
        if (esClaveDeEdad(k)) continue;
        const valor = k.slice(k.indexOf("|") + 1);
        const previo = normalizado.get(seudonimo);
        if (previo === undefined || valor.length > previo.length) normalizado.set(seudonimo, valor);
      }
    }
    const filas: { entidades: Anonimizacion["entidades"]; texto: string | null }[] =
      await this.dataSource.query(
        `SELECT a.entidades AS entidades, d.texto_extraido AS texto
           FROM anonimizaciones a JOIN caso_documentos d ON d.id = a.documento_id
          WHERE d.caso_id = $1`,
        [casoId],
      );
    const originales = new Map<string, string[]>();
    for (const f of filas) {
      if (!f.texto) continue;
      for (const e of f.entidades) {
        const lista = originales.get(e.seudonimo) ?? [];
        lista.push(f.texto.slice(e.inicio, e.fin));
        originales.set(e.seudonimo, lista);
      }
    }
    for (const [seudonimo, textos] of originales) {
      const buscado = normalizado.get(seudonimo);
      const exacto = buscado === undefined ? undefined : textos.find((t) => normalizarValor(t) === buscado);
      const elegido = exacto ?? textos.reduce((a, b) => (b.length > a.length ? b : a));
      inverso.set(seudonimo, elegido);
    }
    for (const [seudonimo, valor] of normalizado) {
      if (!inverso.has(seudonimo)) inverso.set(seudonimo, valor);
    }
    return inverso;
  }

  /**
   * Seudónimos válidos del caso: los del mapa cifrado y los de las entidades guardadas (incluye los que no se
   * registran en el mapa, como la edad de un menor). La guardia de envío marca como riesgo cualquier otro.
   */
  async seudonimosDelCaso(casoId: string): Promise<Set<string>> {
    const clave = this.clave();
    const validos = new Set<string>();
    const fila = await this.dataSource.manager.findOne(CasoSeudonimos, { where: { casoId } });
    if (fila) {
      for (const seudonimo of Object.values(this.leerMapa(fila, clave).entradas)) validos.add(seudonimo);
    }
    const filas: { entidades: Anonimizacion["entidades"] }[] = await this.dataSource.query(
      `SELECT a.entidades AS entidades FROM anonimizaciones a JOIN caso_documentos d ON d.id = a.documento_id
        WHERE d.caso_id = $1`,
      [casoId],
    );
    for (const f of filas) for (const e of f.entidades) validos.add(e.seudonimo);
    return validos;
  }

  /* ------------------------------------------------------------------ */

  private comprobarTamano(texto: string): void {
    if (texto.length > MAX_CARACTERES_ANONIMIZAR) {
      throw new PayloadTooLargeException(
        `El documento supera el máximo de ${MAX_CARACTERES_ANONIMIZAR.toLocaleString("es-BO")} caracteres para anonimizarlo`,
      );
    }
  }

  /** Reglas de un dato agregado a mano (400 con mensaje claro si no se cumplen). */
  private validarAgregado(
    texto: string,
    a: { inicio: number; fin: number; categoria: string },
  ): void {
    const parte = texto.slice(a.inicio, a.fin);
    const alfanumericos = parte.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
    if (alfanumericos < 2) {
      throw new BadRequestException(
        "Un dato agregado debe tener al menos 2 caracteres alfanuméricos",
      );
    }
    if (a.fin - a.inicio > MAX_LARGO_DATO) {
      throw new BadRequestException(
        `Un dato agregado admite como máximo ${MAX_LARGO_DATO} caracteres`,
      );
    }
    if (a.categoria === "PERSONA" || a.categoria === "MENOR") {
      const palabras = parte.trim().split(/\s+/).filter(Boolean).length;
      if (palabras > MAX_PALABRAS_NOMBRE || a.fin - a.inicio > MAX_LARGO_NOMBRE) {
        throw new BadRequestException(
          `Un nombre agregado (PERSONA o MENOR) admite como máximo ${MAX_PALABRAS_NOMBRE} palabras y ${MAX_LARGO_NOMBRE} caracteres`,
        );
      }
    }
  }

  /**
   * Aplica los ajustes de la petición sobre los guardados (función pura salvo los errores 400).
   * `quitar` solo acepta el rango exacto de una entidad actual o de un agregado.
   */
  private planificarAjustes(
    texto: string,
    previa: Anonimizacion,
    mapa: MapaSeudonimos,
    agregar: { inicio: number; fin: number; categoria: string }[],
    quitar: { inicio: number; fin: number }[],
  ): {
    ajustes: Ajustes;
    mapa: MapaSeudonimos;
    noEsDato: Set<string>;
    deshechos: AjusteQuitar[];
  } {
    const noEsDato = new Set(mapa.noEsDato);
    const previos = previa.ajustes as Ajustes;
    const agregadosIniciales = previos.agregar;
    let agregados = [...previos.agregar];
    let quitados = [...previos.quitar];
    const deshechos: AjusteQuitar[] = [];
    const claveDe = (categoria: string, inicio: number, fin: number): string =>
      `${categoria}|${normalizarValor(texto.slice(inicio, fin))}`;
    const mismo = (x: { inicio: number; fin: number }, y: { inicio: number; fin: number }) =>
      x.inicio === y.inicio && x.fin === y.fin;

    const unicos = quitar.filter((q, i) => quitar.findIndex((x) => mismo(x, q)) === i);
    for (const q of unicos) {
      if (agregadosIniciales.some((a) => mismo(a, q))) {
        // Un agregado se deshace sin más: no se marca como «no es dato» del caso.
        agregados = agregados.filter((a) => !mismo(a, q));
        deshechos.push({ inicio: q.inicio, fin: q.fin });
        continue;
      }
      const entidad = previa.entidades.find((e) => mismo(e, q));
      if (!entidad) {
        throw new BadRequestException(
          "Solo se puede quitar un dato detectado o agregado: el rango debe coincidir exactamente con él",
        );
      }
      noEsDato.add(claveDe(entidad.categoria, entidad.inicio, entidad.fin));
      agregados = agregados.filter((a) => !solapan(a, entidad));
      if (!quitados.some((x) => mismo(x, q))) quitados.push({ inicio: q.inicio, fin: q.fin });
    }
    for (const a of agregar) {
      quitados = quitados.filter((q) => !solapan(q, a));
      // Restablecer: solo se retira la entrada de esa categoría y ese valor.
      noEsDato.delete(claveDe(a.categoria, a.inicio, a.fin));
      agregados = agregados.filter((x) => !mismo(x, a));
      agregados.push({
        inicio: a.inicio,
        fin: a.fin,
        categoria: a.categoria as Ajustes["agregar"][number]["categoria"],
      });
    }
    if (agregados.length > MAX_AJUSTES_ACUMULADOS || quitados.length > MAX_AJUSTES_ACUMULADOS) {
      throw new BadRequestException("Demasiados ajustes acumulados en este documento");
    }
    if (noEsDato.size > MAX_NO_ES_DATO) {
      throw new BadRequestException("Demasiados valores marcados como «no es dato» en este caso");
    }
    return { ajustes: { agregar: agregados, quitar: quitados }, mapa, noEsDato, deshechos };
  }

  /** Ejecuta el motor aislado; si se agota el tiempo o la memoria responde 422 y no se guarda nada. */
  private async motor(entrada: EntradaMotor): Promise<SalidaMotor> {
    try {
      return await anonimizarAislado(entrada);
    } catch (error) {
      if (error instanceof DocumentoDemasiadoComplejoError) {
        this.logger.warn("Anonimización abortada: tiempo o memoria agotados");
        throw new UnprocessableEntityException(MENSAJE_COMPLEJO);
      }
      this.logger.error("Falló el motor de anonimización");
      throw new InternalServerErrorException("No se pudo anonimizar el documento");
    }
  }

  /**
   * Calcula FUERA de la transacción y guarda dentro de ella:
   * 1) lee mapa y anonimización sin bloqueo, 2) calcula en el worker, 3) abre la transacción con
   * `FOR UPDATE`, 4) si el mapa o el documento cambiaron vuelve a empezar, 5) guarda.
   * En el último intento calcula dentro de la transacción (con el bloqueo tomado) para no fallar.
   */
  private async recalcular(p: {
    casoId: string;
    documentoId: string;
    usuarioId: string;
    clave: Buffer;
    accion: "anonimizar" | "ajustar";
    calcular: (lectura: Lectura) => Promise<Resultado>;
  }): Promise<void> {
    const { casoId, documentoId, usuarioId, clave } = p;
    for (let intento = 1; intento <= MAX_INTENTOS; intento++) {
      let previo: { lectura: Lectura; resultado: Resultado } | null = null;
      if (intento < MAX_INTENTOS) {
        const filaLibre = await this.dataSource.manager.findOne(CasoSeudonimos, {
          where: { casoId },
        });
        const previaLibre = await this.dataSource.manager.findOne(Anonimizacion, {
          where: { documentoId },
        });
        const lectura: Lectura = {
          versionMapa: filaLibre?.version ?? 1,
          mapa: filaLibre ? this.leerMapa(filaLibre, clave) : mapaVacio(),
          previa: previaLibre,
          nombres: await this.nombresConocidos(this.dataSource.manager, casoId),
          cis: await this.cisConocidos(this.dataSource.manager, casoId),
        };
        previo = { lectura, resultado: await p.calcular(lectura) };
      }
      const guardado = await this.dataSource.transaction(async (em) => {
        const fila = await this.bloquearMapa(em, casoId, clave);
        const previa = await em.findOne(Anonimizacion, { where: { documentoId } });
        let lectura: Lectura;
        let resultado: Resultado;
        if (previo) {
          const cambio =
            fila.version !== previo.lectura.versionMapa ||
            (previa?.version ?? 0) !== (previo.lectura.previa?.version ?? 0);
          if (cambio) return false;
          ({ lectura, resultado } = previo);
        } else {
          lectura = {
            versionMapa: fila.version,
            mapa: this.leerMapa(fila, clave),
            previa,
            nombres: await this.nombresConocidos(em, casoId),
            cis: await this.cisConocidos(em, casoId),
          };
          resultado = await p.calcular(lectura);
        }
        await this.guardarMapa(em, fila, resultado.salida.mapa, clave);
        await this.guardarAnonimizacion(em, previa, documentoId, {
          textoAnonimo: resultado.salida.textoAnonimo,
          entidades: resultado.salida.entidades,
          ajustes: resultado.ajustes,
          cobertura: resultado.salida.cobertura,
          versionMapa: fila.version + 1,
        });
        if (mapaGano(lectura.mapa, resultado.salida.mapa)) {
          await this.desactualizarRevisados(em, casoId, documentoId);
        }
        await this.auditoria.registrar(p.accion, { documentoId, casoId, usuarioId }, em);
        return true;
      });
      if (guardado) return;
    }
    throw new ConflictException(
      "Otro cambio simultáneo en el caso impidió guardar; inténtalo de nuevo",
    );
  }

  /** Los demás documentos revisados del caso ya no reflejan el mapa: vuelven a borrador y su versión sube. */
  private async desactualizarRevisados(
    em: EntityManager,
    casoId: string,
    documentoId: string,
  ): Promise<void> {
    await em
      .createQueryBuilder()
      .update(Anonimizacion)
      .set({
        estado: "borrador",
        revisadoPorUsuarioId: null,
        revisadoEn: null,
        revisionAutomatica: false,
        version: () => "version + 1",
      })
      .where(
        "estado = :estado AND documento_id <> :documentoId AND documento_id IN (SELECT id FROM caso_documentos WHERE caso_id = :casoId)",
        { estado: "revisado", documentoId, casoId },
      )
      .execute();
  }

  private async leer(casoId: string, documentoId: string): Promise<AnonimizacionDetalle> {
    const fila = await this.anonimizacionRepository.findOne({ where: { documentoId } });
    if (!fila) throw new NotFoundException("La anonimización aún no se generó");
    return {
      estado: fila.estado,
      version: fila.version,
      textoAnonimo: fila.textoAnonimo,
      entidades: fila.entidades,
      cobertura: fila.cobertura,
      revisadoPor: fila.revisionAutomatica
        ? "Revisión automática"
        : fila.revisadoPorUsuarioId
          ? await this.nombreDe(fila.revisadoPorUsuarioId)
          : null,
      revisadoEn: fila.revisadoEn,
      automatica: fila.revisionAutomatica,
      riesgos: await this.riesgosDelTexto(casoId, fila.textoAnonimo),
    };
  }

  /**
   * Riesgo residual de un texto anonimizado del caso. Es la ÚNICA función que decide qué es un riesgo: la usan la
   * guardia de envío a la IA y el campo `riesgos` de la revisión, con los mismos seudónimos válidos del caso.
   */
  async riesgosDelTexto(casoId: string, textoAnonimo: string): Promise<RiesgoResidual[]> {
    const validos = await this.seudonimosDelCaso(casoId);
    const descartados = await this.riesgosDescartados(casoId);
    const hallazgos: RiesgoResidual[] = escanearRiesgoResidual(textoAnonimo, validos, descartados).map((h) => ({
      categoria: h.categoria,
      inicio: h.inicio,
      fin: h.fin,
    }));
    // El CI de un cliente del caso es un dato conocido: si aparece en claro es siempre un riesgo.
    const cis = await this.cisConocidos(this.dataSource.manager, casoId);
    if (cis.length > 0) {
      for (const h of hallazgosDeConocidos(textoAnonimo, cis)) {
        if (!hallazgos.some((x) => h.inicio >= x.inicio && h.fin <= x.fin)) hallazgos.push(h);
      }
      hallazgos.sort((a, b) => a.inicio - b.inicio || b.fin - a.fin);
    }
    return hallazgos;
  }

  /**
   * Datos personales en un texto SIN caso (consulta general del chat): no hay mapa ni seudónimos, así que no se admite
   * ninguno. Junta lo que el motor detectaría como dato personal (nombres, CI, teléfonos, correos...) con el escáner de
   * riesgo residual sin seudónimos válidos (también marca cualquier `[PERSONA_1]` escrito a mano). Solo posiciones sobre
   * el texto recibido: nunca el valor. No escribe nada.
   */
  async riesgosSinCaso(texto: string, abogadoId: string | null = null): Promise<RiesgoResidual[]> {
    this.comprobarTamano(texto);
    const conocidos = abogadoId ? await this.datosConocidosDelAbogado(abogadoId) : [];
    const salida = await this.motor({
      texto,
      nombresConocidos: conocidos.filter((c) => !/^[\d\s+()./-]+$/.test(c)),
      mapa: mapaVacio(),
      ajustes: { agregar: [], quitar: [] },
    });
    const hallazgos: RiesgoResidual[] = salida.entidades
      .filter((e) => CATEGORIAS_PERSONALES.has(e.categoria))
      .map((e) => ({ categoria: e.categoria, inicio: e.inicio, fin: e.fin }));
    for (const h of escanearRiesgoResidual(texto, new Set<string>())) {
      hallazgos.push({ categoria: h.categoria, inicio: h.inicio, fin: h.fin });
    }
    hallazgos.push(...hallazgosDeConocidos(texto, conocidos), ...hallazgosPorRelacion(texto));
    hallazgos.sort((a, b) => a.inicio - b.inicio || b.fin - a.fin);
    // Se descartan los que quedan dentro de otro ya anotado (el mismo dato visto por dos detectores).
    const unicos: RiesgoResidual[] = [];
    for (const h of hallazgos) {
      const previo = unicos[unicos.length - 1];
      if (previo && h.inicio >= previo.inicio && h.fin <= previo.fin) continue;
      unicos.push(h);
    }
    return unicos;
  }

  /**
   * Datos reales que el sistema ya conoce del abogado (sus clientes y las partes de sus admisiones en curso): sirven para
   * reconocer en un texto sin caso a una persona real que el motor no detectaría solo. Nunca salen del servidor.
   */
  private async datosConocidosDelAbogado(abogadoId: string): Promise<string[]> {
    const valores = new Set<string>();
    const clientes: { nombre_completo: string | null; telefono: string | null; ci: string | null }[] = await this.dataSource.query(
      "SELECT nombre_completo, telefono, ci FROM clientes WHERE abogado_id = $1 LIMIT 2000",
      [abogadoId],
    );
    for (const c of clientes) {
      for (const v of [c.nombre_completo, c.telefono, c.ci]) if (v && v.trim().length >= 4) valores.add(v.trim());
    }
    const admisiones: { id: string }[] = await this.dataSource.query(
      "SELECT id FROM casos WHERE abogado_id = $1 AND estado = 'admision' ORDER BY created_at DESC LIMIT 20",
      [abogadoId],
    );
    for (const a of admisiones) {
      try {
        for (const v of (await this.mapaInverso(a.id)).values()) if (v.trim().length >= 5) valores.add(v.trim());
      } catch {
        this.logger.warn(`No se pudo leer el mapa de la admisión ${a.id}`);
      }
    }
    return [...valores];
  }

  /** Valores normalizados que el abogado descartó como riesgo en este caso (claves `RIESGO|valor` de `noEsDato`). */
  private async riesgosDescartados(casoId: string): Promise<Set<string>> {
    const clave = this.clave();
    const fila = await this.dataSource.manager.findOne(CasoSeudonimos, { where: { casoId } });
    const valores = new Set<string>();
    if (!fila) return valores;
    for (const k of this.leerMapa(fila, clave).noEsDato) {
      if (k.startsWith(PREFIJO_RIESGO)) valores.add(k.slice(PREFIJO_RIESGO.length));
    }
    return valores;
  }

  /** Nombre legible: el del abogado vinculado o, si no hay, el del usuario (o su correo). */
  private async nombreDe(usuarioId: string): Promise<string | null> {
    const abogado = await this.abogadoRepository.findOne({ where: { usuarioId } });
    if (abogado?.nombre) return abogado.nombre;
    const usuario = await this.usuarioRepository.findOne({ where: { id: usuarioId } });
    return usuario ? usuario.nombreCompleto || usuario.email : null;
  }

  /** Nombres completos que el sistema ya conoce del caso: su cliente y su abogado. */
  private async nombresConocidos(em: EntityManager, casoId: string): Promise<string[]> {
    const caso = await em.findOne(Caso, {
      where: { id: casoId },
      relations: { cliente: true, abogado: true },
    });
    return [caso?.cliente?.nombreCompleto, caso?.abogado?.nombre].filter(
      (n): n is string => typeof n === "string" && n.trim().length > 0,
    );
  }

  /** CI de los clientes del caso (número y, si hay, con extensión): datos personales que el motor y el escáner conocen. */
  private async cisConocidos(em: EntityManager, casoId: string): Promise<string[]> {
    const filas: { ci: string | null }[] = await em.query(
      "SELECT cl.ci FROM casos c JOIN clientes cl ON cl.id = c.cliente_id WHERE c.id = $1 AND cl.ci IS NOT NULL",
      [casoId],
    );
    return filas.map((f) => (f.ci ?? "").trim()).filter((c) => c.length > 0);
  }

  /** Crea la fila del mapa si no existe y la bloquea (SELECT ... FOR UPDATE) hasta el fin de la transacción. */
  private async bloquearMapa(
    em: EntityManager,
    casoId: string,
    clave: Buffer,
  ): Promise<CasoSeudonimos> {
    await em
      .createQueryBuilder()
      .insert()
      .into(CasoSeudonimos)
      .values({ casoId, mapaCifrado: cifrar(JSON.stringify(mapaVacio()), clave, casoId) })
      .orIgnore()
      .execute();
    const fila = await em.findOne(CasoSeudonimos, {
      where: { casoId },
      lock: { mode: "pessimistic_write" },
    });
    if (!fila) throw new InternalServerErrorException("No se pudo abrir el mapa del caso");
    return fila;
  }

  private leerMapa(fila: CasoSeudonimos, clave: Buffer): MapaSeudonimos {
    try {
      const mapa = JSON.parse(descifrar(fila.mapaCifrado, clave, fila.casoId)) as MapaSeudonimos;
      return {
        version: 1,
        contadores: mapa.contadores ?? {},
        entradas: mapa.entradas ?? {},
        noEsDato: mapa.noEsDato ?? [],
      };
    } catch {
      this.logger.error(`No se pudo descifrar el mapa del caso ${fila.casoId}`);
      throw new InternalServerErrorException(
        "No se pudo leer el mapa de seudónimos del caso (¿cambió ANONIMIZACION_CLAVE?)",
      );
    }
  }

  private async guardarMapa(
    em: EntityManager,
    fila: CasoSeudonimos,
    mapa: MapaSeudonimos,
    clave: Buffer,
  ): Promise<void> {
    await em.update(CasoSeudonimos, { casoId: fila.casoId }, {
      mapaCifrado: cifrar(JSON.stringify(mapa), clave, fila.casoId),
      version: fila.version + 1,
    });
  }

  private async guardarAnonimizacion(
    em: EntityManager,
    previa: Anonimizacion | null,
    documentoId: string,
    datos: Pick<
      Anonimizacion,
      "textoAnonimo" | "entidades" | "ajustes" | "cobertura" | "versionMapa"
    >,
  ): Promise<void> {
    const comunes = {
      ...datos,
      estado: "borrador" as const,
      revisadoPorUsuarioId: null,
      revisadoEn: null,
      revisionAutomatica: false,
    };
    if (previa) {
      await em.update(Anonimizacion, previa.id, {
        ...comunes,
        version: previa.version + 1,
      });
    } else {
      await em.insert(Anonimizacion, { documentoId, ...comunes, version: 1 });
    }
  }
}

const escaparPatron = (v: string): string => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Posiciones de los datos reales conocidos (nombres, teléfonos...) dentro de un texto sin caso. Los números se buscan
 * con separadores opcionales; el resto ignora mayúsculas y espacios repetidos.
 */
function hallazgosDeConocidos(texto: string, conocidos: string[]): RiesgoResidual[] {
  const salida: RiesgoResidual[] = [];
  for (const valor of conocidos) {
    const esCI = /^\d[\d .]*(?:\s?-\s?(?:\d[a-z]|[a-z]\d?))?(?:\s?[a-z]{2})?\s*$/i.test(valor);
    const digitos = esCI ? numeroBaseCI(valor) : valor.replace(/\D/g, "");
    const numerico = esCI
      ? digitos.length >= 5
      : digitos.length >= 5 && digitos.length >= valor.replace(/\s/g, "").length * 0.7;
    const patron = numerico
      ? [...digitos].join("[ .-]?") +
        "(?:\\s?-\\s?(?:\\d[a-z]|[a-z]\\d?))?(?:\\s?(?:lp|cb|sc|or|pt|ch|tj|be|pd))?"
      : valor.split(/\s+/).map(escaparPatron).join("\\s+");
    let regex: RegExp;
    try {
      regex = new RegExp(`(?<![\\p{L}\\p{N}])${patron}(?![\\p{L}\\p{N}])`, "giu");
    } catch {
      continue;
    }
    for (const m of texto.matchAll(regex)) {
      salida.push({ categoria: numerico ? "DIGITOS" : "NOMBRE_PROBABLE", inicio: m.index, fin: m.index + m[0].length });
    }
  }
  return salida;
}

const RELACION =
  /(?<![\p{L}])(?:mi|mis|su|sus)\s+(?:cliente|clienta|hijo|hija|menor|esposo|esposa|hermano|hermana)\s+(\p{L}[\p{L}'’-]+)/giu;

/** Una palabra con mayúscula inicial tras «mi cliente», «mi hijo»... es casi siempre un nombre propio. */
function hallazgosPorRelacion(texto: string): RiesgoResidual[] {
  const salida: RiesgoResidual[] = [];
  for (const m of texto.matchAll(RELACION)) {
    const nombre = m[1];
    // Solo cuenta si empieza con mayúscula (un nombre propio), no «mi hijo menor».
    if (nombre[0] === nombre[0].toLowerCase()) continue;
    if (EXCLUIDOS.has(normalizarValor(nombre))) continue;
    const fin = m.index + m[0].length;
    salida.push({ categoria: "NOMBRE_PROBABLE", inicio: fin - nombre.length, fin });
  }
  return salida;
}
