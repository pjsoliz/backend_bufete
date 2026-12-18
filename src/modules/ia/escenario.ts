import { BadRequestException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { leerConfigIa } from "./ia-config";
import { ESCENARIOS_FALSO, esEscenarioFalso } from "./proveedores/proveedor-falso";

/**
 * Escenario de prueba (`x-ia-escenario`): solo se acepta con `IA_PROVEEDOR=falso` y `NODE_ENV` explícito en
 * development/test, o con `IA_PERMITIR_ESCENARIOS=true`. Con `NODE_ENV` sin definir se ignora. En cualquier otro
 * caso se ignora sin avisar. Con valor inválido (donde sí se acepta) responde 400.
 */
export function escenarioDeCabecera(config: ConfigService, cabecera: string | string[] | undefined): string | null {
  const valor = Array.isArray(cabecera) ? cabecera[0] : cabecera;
  if (valor === undefined || valor === "") return null;
  if (!leerConfigIa(config).escenariosPermitidos) return null;
  if (!esEscenarioFalso(valor)) {
    throw new BadRequestException(`x-ia-escenario debe ser ${ESCENARIOS_FALSO.join(", ")}`);
  }
  return valor;
}
