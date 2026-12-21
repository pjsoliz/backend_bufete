import { TypeOrmModuleOptions } from "@nestjs/typeorm";
import { ConfigService } from "@nestjs/config";

export const getDatabaseConfig = (
  configService: ConfigService,
): TypeOrmModuleOptions => ({
  type: "postgres",
  host: configService.get<string>("DB_HOST"),
  port: configService.get<number>("DB_PORT"),
  username: configService.get<string>("DB_USERNAME"),
  password: configService.get<string>("DB_PASSWORD"),
  database: configService.get<string>("DB_DATABASE"),
  entities: [__dirname + "/../**/*.entity{.ts,.js}"],
  synchronize: false,
  // Sesión en UTC: los TIMESTAMP sin zona (created_at) se guardan en UTC; el control procesal los convierte a hora de Bolivia.
  extra: { options: "-c timezone=UTC" },
  logging: false,
  ssl:
    configService.get<string>("NODE_ENV") === "production"
      ? { rejectUnauthorized: false }
      : false,
});
