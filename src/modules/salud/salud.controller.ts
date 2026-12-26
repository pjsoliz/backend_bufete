import { Controller, Get } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { Public } from "../../auth/decorators/auth.decorators";

/** Comprobación de vida para el despliegue y los monitores: pública y sin datos. */
@Controller("salud")
export class SaludController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Public()
  // Los monitores consultan seguido: límite propio y generoso (600 por minuto por IP).
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Get()
  async salud(): Promise<{ estado: "ok"; bd: "ok" | "error" }> {
    try {
      await this.dataSource.query("SELECT 1");
      return { estado: "ok", bd: "ok" };
    } catch {
      return { estado: "ok", bd: "error" };
    }
  }
}
