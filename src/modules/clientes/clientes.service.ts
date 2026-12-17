import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, Like, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { soloDefinidos } from "../../common/utils/solo-definidos";
import { asegurarAbogadoActivo } from "../../common/utils/asegurar-abogado-activo";
import { Abogado } from "../../entities/abogado.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Caso } from "../../entities/caso.entity";
import { borrarArchivosDeCasos } from "../../common/utils/almacenamiento-documentos";
import { CreateClienteDto, UpdateClienteDto } from "./dto/cliente.dto";
import {
  asegurarSinPendientes,
  reasignarPendientes,
} from "./reasignar-pendientes";

@Injectable()
export class ClientesService {
  constructor(
    @InjectRepository(Cliente)
    private readonly clienteRepository: Repository<Cliente>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
  ) {}

  async create(dto: CreateClienteDto, alcance: Alcance): Promise<Cliente> {
    const abogadoId = alcance ?? dto.abogadoId ?? null;
    if (!alcance && abogadoId) {
      await this.asegurarAbogado(abogadoId);
    }
    return this.clienteRepository.save(
      this.clienteRepository.create({ ...dto, abogadoId }),
    );
  }

  findAll(alcance: Alcance, busqueda?: string): Promise<Cliente[]> {
    const base: FindOptionsWhere<Cliente> = alcance
      ? { abogadoId: alcance }
      : {};
    const patron = busqueda ? Like(`%${busqueda}%`) : undefined;
    const where: FindOptionsWhere<Cliente> | FindOptionsWhere<Cliente>[] =
      patron
        ? [
            { ...base, nombreCompleto: patron },
            { ...base, email: patron },
            { ...base, telefono: patron },
          ]
        : base;
    return this.clienteRepository.find({
      where,
      order: { nombreCompleto: "ASC" },
    });
  }

  /** Un cliente ajeno responde 404 para no revelar que existe. */
  async findOne(id: string, alcance: Alcance): Promise<Cliente> {
    const cliente = await this.clienteRepository.findOne({
      where: alcance ? { id, abogadoId: alcance } : { id },
      relations: ["citas"],
    });
    if (!cliente) {
      throw new NotFoundException(`Cliente con ID ${id} no encontrado`);
    }
    if (alcance) {
      cliente.citas = cliente.citas.filter((c) => c.abogadoId === alcance);
    }
    return cliente;
  }

  async update(
    id: string,
    dto: UpdateClienteDto,
    alcance: Alcance,
  ): Promise<Cliente> {
    const actual = await this.findOne(id, alcance);
    let nuevoAbogadoId: string | null = null;
    if (dto.abogadoId !== undefined) {
      if (alcance && dto.abogadoId !== alcance) {
        throw new BadRequestException(
          "Solo el administrador puede reasignar un cliente",
        );
      }
      if (dto.abogadoId && dto.abogadoId !== actual.abogadoId) {
        await asegurarAbogadoActivo(this.abogadoRepository, dto.abogadoId);
        nuevoAbogadoId = dto.abogadoId;
      }
    }
    const quitaResponsable = dto.abogadoId === null && !!actual.abogadoId;
    const cambios = soloDefinidos(dto);
    if (Object.keys(cambios).length > 0) {
      await this.clienteRepository.manager.transaction(async (manager) => {
        if (quitaResponsable) {
          await asegurarSinPendientes(manager, id);
        }
        await manager.update(Cliente, id, cambios);
        if (nuevoAbogadoId) {
          await reasignarPendientes(manager, id, nuevoAbogadoId);
        }
      });
    }
    return this.findOne(id, alcance);
  }

  async remove(id: string): Promise<{ message: string }> {
    const cliente = await this.findOne(id, undefined);
    const casos = await this.clienteRepository.manager.find(Caso, {
      where: { clienteId: id },
      select: { id: true },
    });
    await this.clienteRepository.remove(cliente);
    await borrarArchivosDeCasos(casos.map((caso) => caso.id));
    return { message: "Cliente eliminado exitosamente" };
  }

  private async asegurarAbogado(id: string): Promise<void> {
    const abogado = await this.abogadoRepository.findOne({ where: { id } });
    if (!abogado) {
      throw new NotFoundException("Abogado no encontrado");
    }
  }
}
