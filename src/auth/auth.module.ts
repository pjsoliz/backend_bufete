import { Module } from "@nestjs/common";
import { JwtModule, JwtSignOptions } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { AuthService } from "./auth.service";
import { AuthController } from "./auth.controller";
import { CorreoModule } from "../modules/correo/correo.module";
import { DosPasosController } from "./dos-pasos.controller";
import { DosPasosService } from "./dos-pasos.service";
import { JwtStrategy } from "./strategies/jwt.strategy";
import { Abogado } from "../entities/abogado.entity";
import { Usuario } from "../entities/usuario.entity";

@Module({
  imports: [
    CorreoModule,
    TypeOrmModule.forFeature([Usuario, Abogado]),
    PassportModule.register({ defaultStrategy: "jwt" }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.get<string>("JWT_SECRET"),
        signOptions: {
          expiresIn: (configService.get<string>("JWT_EXPIRES_IN") ||
            "8h") as JwtSignOptions["expiresIn"],
        },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController, DosPasosController],
  providers: [AuthService, DosPasosService, JwtStrategy],
  exports: [AuthService, JwtStrategy, PassportModule, JwtModule],
})
export class AuthModule {}
