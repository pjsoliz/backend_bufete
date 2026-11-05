import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { TipoCaso } from '../../entities/tipo-caso.entity';
import { CreateTipoCasoDto, UpdateTipoCasoDto } from './dto/tipo-caso.dto';

@Injectable()
export class TiposCasoService {
  constructor(
    @InjectRepository(TipoCaso)
    private readonly tipoCasoRepository: Repository<TipoCaso>,
  ) {}

  create(dto: CreateTipoCasoDto): Promise<TipoCaso> {
    return this.tipoCasoRepository.save(this.tipoCasoRepository.create(dto));
  }

  findAll(areaDerechoId?: string, activo?: boolean): Promise<TipoCaso[]> {
    const where: FindOptionsWhere<TipoCaso> = {};
    if (areaDerechoId) where.areaDerechoId = areaDerechoId;
    if (activo !== undefined) where.activo = activo;
    return this.tipoCasoRepository.find({
      where,
      relations: ['areaDerecho'],
      order: { nombre: 'ASC' },
    });
  }

  async findOne(id: string): Promise<TipoCaso> {
    const tipoCaso = await this.tipoCasoRepository.findOne({
      where: { id },
      relations: ['areaDerecho'],
    });
    if (!tipoCaso) {
      throw new NotFoundException(`Tipo de caso con ID ${id} no encontrado`);
    }
    return tipoCaso;
  }

  async update(id: string, dto: UpdateTipoCasoDto): Promise<TipoCaso> {
    await this.findOne(id);
    await this.tipoCasoRepository.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ message: string }> {
    const tipoCaso = await this.findOne(id);
    await this.tipoCasoRepository.remove(tipoCaso);
    return { message: 'Tipo de caso eliminado exitosamente' };
  }
}
