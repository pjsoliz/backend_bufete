import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Abogado } from "../../entities/abogado.entity";
import { AbogadosController } from "./abogados.controller";
import { AbogadosService } from "./abogados.service";

@Module({
  imports: [TypeOrmModule.forFeature([Abogado])],
  controllers: [AbogadosController],
  providers: [AbogadosService],
  exports: [AbogadosService],
})
export class AbogadosModule {}
