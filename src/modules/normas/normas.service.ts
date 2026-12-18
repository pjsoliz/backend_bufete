import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { BuscarNormasDto, ResultadoBusquedaNorma } from "./dto/buscar-normas.dto";
import {
  ArticuloCorpus,
  ConsultaCorpus,
  NormaCorpus,
  ResultadoCita,
  verificarCita,
} from "./verificar-cita";

const MAX_RESULTADOS = 20;

interface FilaBusqueda {
  id: string;
  norma_id: string;
  norma: string;
  numero_norma: string | null;
  articulo: string;
  epigrafe: string | null;
  extracto: string;
  fuente: string | null;
  vigente: boolean;
  ficticia: boolean;
}

@Injectable()
export class NormasService implements ConsultaCorpus {
  constructor(private readonly dataSource: DataSource) {}

  /** Búsqueda de texto completo en español (`websearch_to_tsquery`); el extracto es texto plano con « ». */
  async buscar(dto: BuscarNormasDto): Promise<ResultadoBusquedaNorma[]> {
    const filas: FilaBusqueda[] = await this.dataSource.query(
      `SELECT a.id, n.id AS norma_id, n.nombre AS norma, n.numero AS numero_norma,
              a.numero_articulo AS articulo, a.epigrafe,
              ts_headline('spanish', a.texto, q.consulta,
                          'StartSel=«,StopSel=»,MaxWords=35,MinWords=15,MaxFragments=1') AS extracto,
              n.fuente_oficial AS fuente, (n.vigente AND a.vigente) AS vigente, n.ficticia
         FROM norma_articulos a
         JOIN normas n ON n.id = a.norma_id,
              websearch_to_tsquery('spanish', $1) AS q(consulta)
        WHERE a.busqueda @@ q.consulta
        ORDER BY ts_rank(a.busqueda, q.consulta) DESC, n.nombre, a.numero_articulo
        LIMIT ${MAX_RESULTADOS}`,
      [dto.q],
    );
    return filas.map((f) => ({
      id: f.id,
      normaId: f.norma_id,
      norma: f.norma,
      numeroNorma: f.numero_norma,
      articulo: f.articulo,
      epigrafe: f.epigrafe,
      extracto: f.extracto,
      fuente: f.fuente,
      vigente: f.vigente,
      ficticia: f.ficticia,
    }));
  }

  /** Norma, número y texto de artículos del corpus (públicos), en el mismo orden de `ids`. Para el Redactor. */
  async textosDeArticulos(
    ids: string[],
  ): Promise<{ norma: string; numeroNorma: string | null; articulo: string; texto: string }[]> {
    if (ids.length === 0) return [];
    const filas: { id: string; norma: string; numero_norma: string | null; articulo: string; texto: string }[] =
      await this.dataSource.query(
        `SELECT a.id, n.nombre AS norma, n.numero AS numero_norma, a.numero_articulo AS articulo, a.texto
           FROM norma_articulos a JOIN normas n ON n.id = a.norma_id
          WHERE a.id = ANY($1::uuid[])`,
        [ids],
      );
    const porId = new Map(filas.map((f) => [f.id, f]));
    return ids
      .map((id) => porId.get(id))
      .filter((f): f is NonNullable<typeof f> => f !== undefined)
      .map((f) => ({ norma: f.norma, numeroNorma: f.numero_norma, articulo: f.articulo, texto: f.texto }));
  }

  async normas(): Promise<NormaCorpus[]> {
    const filas: { id: string; nombre: string; numero: string | null; vigente: boolean; fuente: string | null }[] =
      await this.dataSource.query(
        "SELECT id, nombre, numero, vigente, fuente_oficial AS fuente FROM normas",
      );
    return filas;
  }

  async articulo(normaId: string, numeroArticulo: string): Promise<ArticuloCorpus | null> {
    const filas: { vigente: boolean }[] = await this.dataSource.query(
      "SELECT vigente FROM norma_articulos WHERE norma_id = $1 AND numero_articulo = $2",
      [normaId, numeroArticulo],
    );
    return filas[0] ?? null;
  }

  /** Para el verificador de la Fase 7: «Art. 210 de la Ley 603» -> VERIFICADO o NO VERIFICADO. */
  verificarCita(texto: string): Promise<ResultadoCita> {
    return verificarCita(texto, this);
  }
}
