import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { Oficina } from '../../entities/oficina.entity';
import { CreateOficinaDto, UpdateOficinaDto } from './dto/oficina.dto';

@Injectable()
export class OficinasService {
  constructor(
    @InjectRepository(Oficina)
    private readonly oficinaRepository: Repository<Oficina>,
  ) {}

  create(dto: CreateOficinaDto): Promise<Oficina> {
    return this.oficinaRepository.save(this.oficinaRepository.create(dto));
  }

  findAll(activo?: boolean): Promise<Oficina[]> {
    const where: FindOptionsWhere<Oficina> = {};
    if (activo !== undefined) where.activo = activo;
    return this.oficinaRepository.find({ where, order: { nombre: 'ASC' } });
  }

  async findOne(id: string): Promise<Oficina> {
    const oficina = await this.oficinaRepository.findOne({ where: { id } });
    if (!oficina) {
      throw new NotFoundException(`Oficina con ID ${id} no encontrada`);
    }
    return oficina;
  }

  async update(id: string, dto: UpdateOficinaDto): Promise<Oficina> {
    await this.findOne(id);
    await this.oficinaRepository.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ message: string }> {
    const oficina = await this.findOne(id);
    await this.oficinaRepository.remove(oficina);
    return { message: 'Oficina eliminada exitosamente' };
  }
}
