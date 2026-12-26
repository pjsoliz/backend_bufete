import "./config/zona-horaria";
import { Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { CABECERA_TOTAL } from "./common/utils/paginacion";
import { esEntornoDePruebas } from "./config/throttle.config";

const ORIGENES_CORS_POR_DEFECTO = "http://localhost:4200,http://localhost:4201";

/**
 * TRUST_PROXY: cuántos proxys confiables hay delante (1 en Railway). Sin definir o `false`: ninguno, y la IP es la de la
 * conexión (así nadie puede inventarla con X-Forwarded-For). `true` equivale a 1.
 */
function confiarEnProxy(): boolean | number {
  const valor = (process.env.TRUST_PROXY ?? "").trim().toLowerCase();
  if (valor === "" || valor === "false" || valor === "0") return false;
  if (valor === "true") return 1;
  const saltos = Number(valor);
  return Number.isInteger(saltos) && saltos > 0 ? saltos : false;
}

/** CORS_ORIGIN admite varios orígenes separados por comas. */
function origenesPermitidos(): string[] {
  return (process.env.CORS_ORIGIN || ORIGENES_CORS_POR_DEFECTO)
    .split(",")
    .map((origen) => origen.trim())
    .filter(Boolean);
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Swagger solo con NODE_ENV=development o test explícito.
  const conSwagger = esEntornoDePruebas(process.env.NODE_ENV);

  app.set("trust proxy", confiarEnProxy());

  // Cabeceras de seguridad. Sin CSP donde hay Swagger UI; la API la consume otro origen.
  app.use(
    helmet({
      contentSecurityPolicy: conSwagger ? false : undefined,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  // Cierre ordenado (SIGTERM/SIGINT): termina las peticiones y cierra la conexión a la base.
  app.enableShutdownHooks();

  // Tope del cuerpo JSON (el texto más largo que acepta la API es el de un borrador editado: 100.000 caracteres).
  app.useBodyParser("json", { limit: "512kb" });

  app.enableCors({
    origin: origenesPermitidos(),
    credentials: true,
    exposedHeaders: [CABECERA_TOTAL],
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

  // Swagger describe toda la API: solo en desarrollo o pruebas.
  if (conSwagger) {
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
  }

  const port = process.env.PORT || 3000;
  await app.listen(port);

  const logger = new Logger("Bootstrap");
  logger.log(`Servidor corriendo en: http://localhost:${port}/api`);
  if (conSwagger)
    logger.log(`Documentación Swagger: http://localhost:${port}/api/docs`);
  logger.log(`Entorno: ${process.env.NODE_ENV || "development"}`);
}

bootstrap();
