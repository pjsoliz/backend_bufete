import { Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";

const ORIGENES_CORS_POR_DEFECTO = "http://localhost:4200,http://localhost:4201";

/** CORS_ORIGIN admite varios orígenes separados por comas. */
function origenesPermitidos(): string[] {
  return (process.env.CORS_ORIGIN || ORIGENES_CORS_POR_DEFECTO)
    .split(",")
    .map((origen) => origen.trim())
    .filter(Boolean);
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Tope del cuerpo JSON (el texto más largo que acepta la API es el de un borrador editado: 100.000 caracteres).
  app.useBodyParser("json", { limit: "512kb" });

  app.enableCors({
    origin: origenesPermitidos(),
    credentials: true,
  });

  app.setGlobalPrefix("api");

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  const config = new DocumentBuilder()
    .setTitle("Bufete Genesis API")
    .setDescription(
      "API para sistema de gestión de citas del Bufete Genesis Integrales",
    )
    .setVersion("1.0")
    .addBearerAuth()
    .addTag("auth", "Autenticación y autorización")
    .addTag("citas", "Gestión de citas")
    .addTag("clientes", "Gestión de clientes")
    .addTag("abogados", "Gestión de abogados")
    .addTag("reportes", "Reportes y estadísticas")
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api/docs", app, document);

  const port = process.env.PORT || 3000;
  await app.listen(port);

  const logger = new Logger("Bootstrap");
  logger.log(`Servidor corriendo en: http://localhost:${port}/api`);
  logger.log(`Documentación Swagger: http://localhost:${port}/api/docs`);
  logger.log(`Entorno: ${process.env.NODE_ENV || "development"}`);
}

bootstrap();
