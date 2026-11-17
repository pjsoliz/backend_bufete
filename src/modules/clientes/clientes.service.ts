import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, Like, Repository } from "typeorm";
import { Cliente } from "../../entities/cliente.entity";
import { CreateClienteDto, UpdateClienteDto } from "./dto/cliente.dto";

@Injectable()
export class ClientesService {
  constructor(
    @InjectRepository(Cliente)
    private readonly clienteRepository: Repository<Cliente>,
  ) {}

  create(dto: CreateClienteDto): Promise<Cliente> {
    return this.clienteRepository.save(this.clienteRepository.create(dto));
  }

  findAll(busqueda?: string): Promise<Cliente[]> {
    const patron = busqueda ? Like(`%${busqueda}%`) : undefined;
    const where: FindOptionsWhere<Cliente>[] | undefined = patron
      ? [{ nombreCompleto: patron }, { email: patron }, { telefono: patron }]
      : undefined;
    return this.clienteRepository.find({
      where,
      order: { nombreCompleto: "ASC" },
    });
  }

  async findOne(id: string): Promise<Cliente> {
    const cliente = await this.clienteRepository.findOne({
      where: { id },
      relations: ["citas"],
    });
    if (!cliente) {
      throw new NotFoundException(`Cliente con ID ${id} no encontrado`);
    }
    return cliente;
  }

  async update(id: string, dto: UpdateClienteDto): Promise<Cliente> {
    await this.findOne(id);
    await this.clienteRepository.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ message: string }> {
    const cliente = await this.findOne(id);
    await this.clienteRepository.remove(cliente);
    return { message: "Cliente eliminado exitosamente" };
  }
}
