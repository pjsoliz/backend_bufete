import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AreaDerecho } from '../../entities/area-derecho.entity';
import { AreasDerechoController } from './areas-derecho.controller';
import { AreasDerechoService } from './areas-derecho.service';

@Module({
  imports: [TypeOrmModule.forFeature([AreaDerecho])],
  controllers: [AreasDerechoController],
  providers: [AreasDerechoService],
  exports: [AreasDerechoService],
})
export class AreasDerechoModule {}
