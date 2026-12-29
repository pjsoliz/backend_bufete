import { ClassSerializerInterceptor, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { APP_GUARD, APP_INTERCEPTOR, Reflector } from "@nestjs/core";

// Config
import { getDatabaseConfig } from "./config/database.config";
import { validateEnv } from "./config/env.validation";
import { getThrottleConfig } from "./config/throttle.config";

// Modules
import { AuthModule } from "./auth/auth.module";
import { CitasModule } from "./modules/citas/citas.module";
import { BloqueosModule } from "./modules/bloqueos/bloqueos.module";
import { AbogadosModule } from "./modules/abogados/abogados.module";
import { AreasDerechoModule } from "./modules/areas-derecho/areas-derecho.module";
import { ClientesModule } from "./modules/clientes/clientes.module";
import { OficinasModule } from "./modules/oficinas/oficinas.module";
import { ReportesModule } from "./modules/reportes/reportes.module";
import { TiposCasoModule } from "./modules/tipos-caso/tipos-caso.module";
import { TiposCitaModule } from "./modules/tipos-cita/tipos-cita.module";
import { UsuariosModule } from "./modules/usuarios/usuarios.module";
import { CasosModule } from "./modules/casos/casos.module";
import { DocumentosModule } from "./modules/documentos/documentos.module";
import { AnonimizacionModule } from "./modules/anonimizacion/anonimizacion.module";
import { IaModule } from "./modules/ia/ia.module";
import { AdmisionesModule } from "./modules/admisiones/admisiones.module";
import { NormasModule } from "./modules/normas/normas.module";
import { RedaccionModule } from "./modules/redaccion/redaccion.module";
import { AnalisisModule } from "./modules/analisis/analisis.module";
import { AgenteModule } from "./modules/agente/agente.module";
import { RevisionesModule } from "./modules/revisiones/revisiones.module";
import { SuscripcionesModule } from "./modules/suscripciones/suscripciones.module";
import { MiCuentaModule } from "./modules/mi-cuenta/mi-cuenta.module";
import { LegalModule } from "./modules/legal/legal.module";
import { SaludModule } from "./modules/salud/salud.module";

// Guards
import { JwtAuthGuard } from "./auth/guards/jwt-auth.guard";
import { RolesGuard } from "./auth/guards/roles.guard";
import { SoloLecturaGuard } from "./modules/suscripciones/solo-lectura.guard";

@Module({
  imports: [
    // Configuración global (se valida al arrancar)
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ".env",
      validate: validateEnv,
    }),

    // TypeORM con configuración de base de datos
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: getDatabaseConfig,
      inject: [ConfigService],
    }),

    // Límite de peticiones por IP (global y estricto en el acceso)
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: getThrottleConfig,
      inject: [ConfigService],
    }),

    // Módulos de la aplicación
    SaludModule,
    AuthModule,
    UsuariosModule,
    ClientesModule,
    AbogadosModule,
    CitasModule,
    BloqueosModule,
    OficinasModule,
    AreasDerechoModule,
    TiposCasoModule,
    TiposCitaModule,
    ReportesModule,
    CasosModule,
    DocumentosModule,
    AnonimizacionModule,
    IaModule,
    AdmisionesModule,
    NormasModule,
    RedaccionModule,
    AnalisisModule,
    AgenteModule,
    RevisionesModule,
    SuscripcionesModule,
    MiCuentaModule,
    LegalModule,
  ],
  providers: [
    // Aplica @Exclude() de las entidades a todas las respuestas
    {
      provide: APP_INTERCEPTOR,
      useFactory: (reflector: Reflector) =>
        new ClassSerializerInterceptor(reflector),
      inject: [Reflector],
    },
    // Guards globales (el límite de peticiones va primero: frena también a quien no tiene token)
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SoloLecturaGuard,
    },
  ],
})
export class AppModule {}
