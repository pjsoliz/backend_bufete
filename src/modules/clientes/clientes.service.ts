import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, Like, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { soloDefinidos } from "../../common/utils/solo-definidos";
import { Abogado } from "../../entities/abogado.entity";
import { Cliente } from "../../entities/cliente.entity";
import { CreateClienteDto, UpdateClienteDto } from "./dto/cliente.dto";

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
    await this.findOne(id, alcance);
    if (dto.abogadoId !== undefined) {
      if (alcance && dto.abogadoId !== alcance) {
        throw new BadRequestException(
          "Solo el administrador puede reasignar un cliente",
        );
      }
      if (!alcance && dto.abogadoId) {
        await this.asegurarAbogado(dto.abogadoId);
      }
    }
    const cambios = soloDefinidos(dto);
    if (Object.keys(cambios).length > 0) {
      await this.clienteRepository.update(id, cambios);
    }
    return this.findOne(id, alcance);
  }

  async remove(id: string): Promise<{ message: string }> {
    const cliente = await this.findOne(id, undefined);
    await this.clienteRepository.remove(cliente);
    return { message: "Cliente eliminado exitosamente" };
  }

  private async asegurarAbogado(id: string): Promise<void> {
    const abogado = await this.abogadoRepository.findOne({ where: { id } });
    if (!abogado) {
      throw new NotFoundException("Abogado no encontrado");
    }
  }
}
