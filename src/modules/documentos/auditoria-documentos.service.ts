import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";
import {
  AccionAuditoria,
  AuditoriaDocumento,
} from "../../entities/auditoria-documento.entity";

/** Escribe el rastro de accesos a documentos. Solo ids, acción y fecha: nunca contenido ni nombres. */
@Injectable()
export class AuditoriaDocumentosService {
  constructor(
    @InjectRepository(AuditoriaDocumento)
    private readonly repository: Repository<AuditoriaDocumento>,
  ) {}

  /** Con `manager` participa en la transacción en curso. */
  async registrar(
    accion: AccionAuditoria,
    ids: { documentoId: string; casoId: string; usuarioId: string },
    manager?: EntityManager,
    version?: number,
  ): Promise<void> {
    const repo = manager ? manager.getRepository(AuditoriaDocumento) : this.repository;
    await repo.insert({
      accion,
      documentoId: ids.documentoId,
      casoId: ids.casoId,
      usuarioId: ids.usuarioId,
      version: version ?? null,
    });
  }
}
