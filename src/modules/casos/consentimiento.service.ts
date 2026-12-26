import { Injectable, NotFoundException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { Caso } from "../../entities/caso.entity";

export interface ConsentimientoVista {
  otorgado: boolean;
  fecha: Date | null;
}

/** Autorización del cliente para usar IA en un caso (o en una admisión). Cada cambio queda como actuación del caso. */
@Injectable()
export class ConsentimientoService {
  constructor(private readonly dataSource: DataSource) {}

  /** Un caso ajeno responde 404. Repetir el mismo valor no cambia la fecha ni duplica la actuación. */
  async registrar(casoId: string, otorgado: boolean, alcance: Alcance, usuarioId: string): Promise<ConsentimientoVista> {
    return this.dataSource.transaction(async (em) => {
      const caso = await em.findOne(Caso, {
        where: alcance ? { id: casoId, abogadoId: alcance } : { id: casoId },
        lock: { mode: "pessimistic_write" },
      });
      if (!caso) throw new NotFoundException("Caso no encontrado");
      if ((caso.iaConsentimientoEn !== null) === otorgado) {
        return { otorgado, fecha: caso.iaConsentimientoEn };
      }
      const fecha = otorgado ? new Date() : null;
      await em.update(Caso, { id: casoId }, { iaConsentimientoEn: fecha, iaConsentimientoPor: otorgado ? usuarioId : null });
      await em.save(
        em.create(CasoActuacion, {
          casoId,
          tipo: "consentimiento_ia",
          titulo: otorgado ? "El cliente autorizó el uso de IA en el caso" : "Se retiró la autorización para usar IA",
          descripcion: null,
          ambito: "despacho",
          usuarioId,
        }),
      );
      return { otorgado, fecha };
    });
  }
}
