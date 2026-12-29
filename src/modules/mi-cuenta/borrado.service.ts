import { Injectable, Logger } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";
import { borrarArchivosDeCasos } from "../../common/utils/almacenamiento-documentos";
import { Alcance } from "../../common/utils/alcance";
import { EventosCuentaService } from "./eventos-cuenta.service";
import { RecuentoDatos } from "./mi-cuenta.types";

const CONTAR = `SELECT (SELECT count(*)::int FROM clientes WHERE abogado_id = $1) AS clientes,
                       (SELECT count(*)::int FROM casos WHERE abogado_id = $1) AS casos,
                       (SELECT count(*)::int FROM citas WHERE abogado_id = $1) AS citas,
                       (SELECT count(*)::int FROM caso_documentos d JOIN casos k ON k.id = d.caso_id WHERE k.abogado_id = $1) AS documentos,
                       (SELECT count(*)::int FROM ia_conversaciones WHERE abogado_id = $1) AS conversaciones`;

/** Un cliente que además tiene un caso o una cita con otro abogado: borrarlo arrastraría datos que no son de quien borra. */
const LO_USA_OTRO = `(EXISTS (SELECT 1 FROM casos k WHERE k.cliente_id = c.id) OR EXISTS (SELECT 1 FROM citas t WHERE t.cliente_id = c.id))`;

/** Borra para siempre los expedientes de un abogado. La cuenta, la suscripción y los pagos se conservan. */
@Injectable()
export class BorradoService {
  private readonly logger = new Logger(BorradoService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly eventos: EventosCuentaService,
  ) {}

  async contar(alcance: Alcance, em: EntityManager = this.dataSource.manager): Promise<RecuentoDatos> {
    const [recuento]: RecuentoDatos[] = await em.query(CONTAR, [alcance]);
    return recuento;
  }

  async borrarTodo(usuarioId: string, alcance: Alcance): Promise<RecuentoDatos> {
    const { recuento, casos } = await this.dataSource.transaction(async (em) => {
      const casos: { id: string }[] = await em.query("SELECT id FROM casos WHERE abogado_id = $1 FOR UPDATE", [alcance]);
      const recuento = await this.contar(alcance, em);
      // Lo que cuelga de un caso, una cita o una conversación (documentos, escritos, mensajes, tareas) cae en cascada.
      for (const tabla of ["ia_conversaciones", "citas", "casos", "bloqueos_horario"]) {
        await em.query(`DELETE FROM ${tabla} WHERE abogado_id = $1`, [alcance]);
      }
      // Tras lo anterior, lo que quede apuntando a estos clientes es de otro abogado: se le deja solo cómo contactarlo.
      await em.query(
        `UPDATE clientes c SET abogado_id = NULL, ci = NULL, ci_extension = NULL, direccion = NULL, fecha_nacimiento = NULL,
                estado_civil = NULL, ocupacion = NULL, notas = NULL
          WHERE c.abogado_id = $1 AND ${LO_USA_OTRO}`,
        [alcance],
      );
      await em.query("DELETE FROM clientes WHERE abogado_id = $1", [alcance]);
      await this.eventos.registrar(usuarioId, "borrar_datos", recuento, em);
      return { recuento, casos };
    });
    // Después de confirmar: si la transacción fallara, los archivos seguirían en su sitio.
    await borrarArchivosDeCasos(casos.map((c) => c.id));
    this.logger.log(`La cuenta ${usuarioId} borró sus datos: ${recuento.casos} caso(s), ${recuento.documentos} documento(s)`);
    return recuento;
  }
}
