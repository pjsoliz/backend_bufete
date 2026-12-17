import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Usuario } from "../../entities/usuario.entity";
import { Abogado } from "../../entities/abogado.entity";
import { AbogadosController } from "./abogados.controller";
import { AbogadosService } from "./abogados.service";

@Module({
  imports: [TypeOrmModule.forFeature([Abogado, Usuario])],
  controllers: [AbogadosController],
  providers: [AbogadosService],
  exports: [AbogadosService],
})
export class AbogadosModule {}
